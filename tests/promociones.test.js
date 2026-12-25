// npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  aplicarPromociones, barrasSemana, cambios, descuentosDe, descuentosVenta, efectoPeps, estadoPromo, faltaParaLlevar, promosDelDia,
  revisarFechas, revisarManual, revisarPromocion, semanaDe, textoFechas, textoTipo,
} from '../js/utils/promociones.js';
import { calcularVenta } from '../js/utils/venta.js';
import { abrirCajaPrueba, cobrarPrueba } from '../js/mocks/ventas.js';
import { fechaIso } from '../js/utils/formato.js';

const promo = (extra) => ({ idPromocion: 1, nombre: 'P', valor: null, lleva: null, paga: null, activo: true, fechas: [{ idFecha: 1, desde: '2026-01-01', hasta: null, dias: [] }], ...extra });
const martes = promo({ idPromocion: 1, tipo: 'PORCENTAJE', valor: 20, alcance: 'ESPECIALIDAD', ids: [3], fechas: [{ desde: '2026-12-01', hasta: null, dias: [2] }] });
const jueves = promo({ idPromocion: 2, tipo: 'PRECIO_ESPECIAL', valor: 5, alcance: 'SERVICIO', ids: [2], fechas: [{ desde: '2026-12-01', hasta: null, dias: [4] }] });
const dosPorUno = promo({ idPromocion: 3, tipo: 'LLEVA_PAGA', lleva: 2, paga: 1, alcance: 'PRODUCTO', ids: [7], fechas: [{ desde: '2026-12-21', hasta: '2026-12-27', dias: [] }] });

test('cada martes y cada jueves: solo ese día, y nunca antes de empezar', () => {
  const dias = (p) => Array.from({ length: 31 }, (_, i) => fechaIso('2026-12-01', i)).filter((f) => promosDelDia([p], f).length);
  assert.deepEqual(dias(martes), ['2026-12-01', '2026-12-08', '2026-12-15', '2026-12-22', '2026-12-29']);
  assert.deepEqual(dias(jueves), ['2026-12-03', '2026-12-10', '2026-12-17', '2026-12-24', '2026-12-31']);
  assert.deepEqual(promosDelDia([martes], '2026-11-24'), []);
  assert.deepEqual(promosDelDia([{ ...martes, activo: false }], '2026-12-08'), []);
});

test('estado y cambios de los días', () => {
  assert.equal(estadoPromo(martes, '2026-12-22'), 'VIGENTE');
  assert.equal(estadoPromo(martes, '2026-12-25'), 'PROGRAMADA');
  assert.equal(estadoPromo(dosPorUno, '2026-12-28'), 'TERMINADA');
  assert.equal(estadoPromo({ ...martes, fechas: [] }, '2026-12-22'), 'SIN_FECHAS');
  const c = cambios([martes, jueves, dosPorUno], '2026-12-26', 5);
  assert.deepEqual(c.map((x) => [x.fecha, x.empiezan.map((p) => p.idPromocion), x.terminan.map((p) => p.idPromocion)]),
    [['2026-12-28', [], [3]], ['2026-12-29', [1], []], ['2026-12-30', [], [1]]]);
});

test('barras de la semana: la temporada es una sola barra y los días sueltos van en otro carril', () => {
  const semana = Array.from({ length: 7 }, (_, i) => fechaIso('2026-12-21', i));
  assert.deepEqual(barrasSemana([martes, jueves, dosPorUno], semana).map((b) => [b.promo.idPromocion, b.columna, b.largo, b.carril]), [[3, 1, 7, 0], [1, 2, 1, 1], [2, 4, 1, 1]]);
});

test('cuánto baja cada tipo; un artículo que ya vale menos no cambia', () => {
  const uno = (p, precioUnitario, extra) => descuentosDe(p, [{ precioUnitario, cantidad: 1, ...extra }])[0];
  assert.equal(uno(martes, 25), 5);
  assert.equal(uno(jueves, 7), 2);
  assert.equal(uno(jueves, 5), 0);
  assert.equal(uno(jueves, 4), 0);
  assert.equal(uno(promo({ tipo: 'MONTO', valor: 5 }), 5), 0);
  assert.equal(uno(promo({ tipo: 'MONTO', valor: 5 }), 12), 5);
  // Precio "desde $45" cobrado en $60: baja lo mismo que la base ($15), quedan $45
  assert.equal(uno(promo({ tipo: 'PRECIO_ESPECIAL', valor: 30 }), 60, { base: 45 }), 15);
});

test('2x1: cada par, con impar, 3x2 y el mismo servicio en dos líneas', () => {
  const con = (p, ...cant) => descuentosDe(p, cant.map((cantidad) => ({ precioUnitario: 5, cantidad })));
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => con(dosPorUno, n)[0]), [0, 5, 5, 10, 10]);
  assert.deepEqual([2, 3, 6].map((n) => con({ ...dosPorUno, lleva: 3, paga: 2 }, n)[0]), [0, 5, 10]);
  assert.deepEqual(con(dosPorUno, 1, 1), [2.5, 2.5]); // se reparte: ninguna línea queda en $0
  // Precios distintos: sale gratis la más barata, y la suma es exacta
  assert.equal(descuentosDe(dosPorUno, [{ precioUnitario: 35, cantidad: 1 }, { precioUnitario: 40, cantidad: 1 }]).reduce((a, b) => a + b), 35);
  assert.deepEqual(faltaParaLlevar({ idProducto: 7 }, 3, [dosPorUno]).faltan, 1);
  assert.equal(faltaParaLlevar({ idProducto: 7 }, 2, [dosPorUno]), null);
});

test('varias promociones: gana la que más baja, no se suman, y cada una solo toca lo suyo', () => {
  const marca = promo({ idPromocion: 9, tipo: 'PORCENTAJE', valor: 10, alcance: 'MARCA', ids: [2] });
  const ampolla = { idProducto: 7, idMarca: 2, precioUnitario: 5 };
  const r = (cantidad) => aplicarPromociones([{ ...ampolla, cantidad }, { idServicio: 7, idEspecialidad: 1, precioUnitario: 10, cantidad: 1 }], [marca, dosPorUno]);
  assert.deepEqual(r(1).map((x) => [x.promo?.idPromocion ?? null, x.descuento]), [[9, 0.5], [null, 0]]);
  assert.deepEqual(r(2).map((x) => [x.promo?.idPromocion ?? null, x.descuento]), [[3, 5], [null, 0]]);
});

test('el descuento a mano va encima de la promoción, en % o en dólares, y no deja la línea en $0', () => {
  const linea = { idServicio: 11, idEspecialidad: 3, precioUnitario: 25, cantidad: 1 };
  const con = (manual) => descuentosVenta([{ ...linea, manual }], [martes])[0];
  assert.deepEqual([con(null).descuento, con(null).neto], [5, 20]);
  assert.equal(con({ tipo: 'PORCENTAJE', valor: 10 }).descuento, 7); // 25 − 5 = 20; el 10 % de 20 = 2
  assert.equal(con({ tipo: 'MONTO', valor: 3 }).descuento, 8);
  assert.ok(revisarManual({ tipo: 'MONTO', valor: 20, motivo: 'x' }, 20).valor);
  assert.ok(revisarManual({ tipo: 'PORCENTAJE', valor: 100, motivo: 'x' }, 20).valor);
  assert.ok(revisarManual({ tipo: 'MONTO', valor: 1, motivo: ' ' }, 20).motivo);
  assert.deepEqual(revisarManual({ tipo: 'MONTO', valor: 1.5, motivo: 'Clienta frecuente' }, 20), {});
});

test('PEPS en un 2x1: salen las dos unidades, cada una con el costo de su lote', () => {
  const producto = { precioVenta: 5, comisionFija: 2, lotes: [
    { idLote: 1, fechaIngreso: '2026-10-01', costoUnitario: 2.3, cantidadDisponible: 1 },
    { idLote: 2, fechaIngreso: '2026-11-01', costoUnitario: 2.6, cantidadDisponible: 9 }] };
  const e = efectoPeps(dosPorUno, producto);
  assert.deepEqual(e.partes.map((x) => [x.idLote, x.cantidad]), [[1, 1], [2, 1]]);
  assert.equal(e.costo, 4.9);
  assert.deepEqual([e.normal.cobra, e.normal.queda], [10, -0.05]);
  assert.deepEqual([e.promo.cobra, e.promo.sinIva, e.promo.queda], [5, 4.42, -4.48]);
  assert.equal(efectoPeps(dosPorUno, { ...producto, lotes: [] }), null);
});

test('formularios: plantilla y fechas', () => {
  const base = { nombre: 'X', tipo: 'PORCENTAJE', valor: 20, ids: [1] };
  assert.deepEqual(revisarPromocion(base), {});
  assert.ok(revisarPromocion({ ...base, valor: 100 }).valor);
  assert.ok(revisarPromocion({ ...base, ids: [] }).ids);
  for (const paga of [2, 3]) assert.ok(revisarPromocion({ ...base, tipo: 'LLEVA_PAGA', lleva: 2, paga }).paga);
  assert.ok(revisarFechas({ desde: '2026-12-01', hasta: null, dias: [] }, 'SEMANAL').dias);
  assert.ok(revisarFechas({ desde: '2026-12-22', hasta: '2026-12-23', dias: [5] }, 'TEMPORADA').dias); // martes y miércoles: no cae viernes
  assert.ok(revisarFechas({ desde: '2026-12-22', hasta: '2026-12-21', dias: [] }, 'TEMPORADA').hasta);
  assert.deepEqual(revisarFechas({ desde: '2026-12-22', hasta: '2026-12-31', dias: [] }, 'TEMPORADA'), {});
  assert.deepEqual(semanaDe('2026-12-27'), { desde: '2026-12-21', hasta: '2026-12-27' });
  assert.equal(textoTipo(dosPorUno), '2x1');
  assert.match(textoFechas({ desde: fechaIso(), hasta: '2099-12-29', dias: [] }), /^De hoy al 29 dic/);
  assert.match(textoFechas({ desde: '2025-01-07', hasta: null, dias: [6, 2] }), /^Todos los martes y sábados, desde el 7 ene/);
});

test('cobrar con promoción: el total, el documento y el 409 si ya no está vigente', () => {
  abrirCajaPrueba({ fondoInicial: 0 });
  const hoy = [{ ...dosPorUno, fechas: [{ desde: fechaIso(), hasta: fechaIso(), dias: [] }] }];
  const venta = { tipoDte: '01', detalle: [{ idProducto: 7, cantidad: 2, precioUnitario: 5, idEmpleado: 1, idPromocion: 3, descuentoTipo: 'PORCENTAJE', descuentoValor: 10, motivoDescuento: 'Clienta frecuente' }], pagos: [{ idFormaPago: 1, monto: 4.5 }] };
  const r = cobrarPrueba(venta, {}, hoy);
  assert.deepEqual([r.descuento, r.total], [5.5, 4.5]);
  assert.throws(() => cobrarPrueba(venta, {}, [{ ...hoy[0], fechas: [] }]), (e) => e.detalle.codigo === 'PROMOCION_NO_VIGENTE');
  assert.equal(calcularVenta({ tipoDte: '01', lineas: [{ precioUnitario: 5, cantidad: 2, descuento: 5.5 }] }).total, 4.5);
});
