// npm test  (usa el corredor de pruebas que trae Node, sin instalar nada)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calcularVenta, revisarPagos, revisarVenta } from '../js/utils/venta.js';
import { FORMAS_PAGO_PRUEBA, abrirCajaPrueba, cobrarPrueba, cajaActualPrueba, cerrarCajaPrueba } from '../js/mocks/ventas.js';

test('factura con 2 líneas y descuento: reparte con resto y cuadra', () => {
  const v = calcularVenta({ tipoDte: '01', descuento: 1, lineas: [{ precioUnitario: 10, cantidad: 1 }, { precioUnitario: 20, cantidad: 1 }] });
  assert.deepEqual(v.lineas.map((l) => l.descuento), [0.33, 0.67]);
  assert.equal(v.total, 29);
  assert.equal(v.descuento, 1);
  assert.deepEqual(v.lineas.map((l) => [l.subtotalSinIva, l.iva]), [[8.56, 1.11], [17.11, 2.22]]);
  assert.equal(v.subtotalSinIva + v.iva, v.total);
});

test('crédito fiscal: IVA sobre el total gravado', () => {
  const v = calcularVenta({ tipoDte: '03', lineas: [{ precioUnitario: 226, cantidad: 1 }] });
  assert.equal(v.lineas[0].bruto, 200);
  assert.deepEqual([v.subtotalSinIva, v.iva, v.total], [200, 26, 226]);
});

test('descuento mayor que la venta lanza error', () => {
  assert.throws(() => calcularVenta({ tipoDte: '01', descuento: 50, lineas: [{ precioUnitario: 10, cantidad: 1 }] }));
});

test('pagos mixtos: débito con referencia + efectivo con cambio', () => {
  const r = revisarPagos(91, [
    { idFormaPago: 2, monto: 50, referencia: '004512' },
    { idFormaPago: 1, monto: 41, montoRecibido: 50 },
  ], FORMAS_PAGO_PRUEBA);
  assert.deepEqual(r, { errores: {}, falta: 0, cambio: 9 });
});

test('pago sin referencia, y pago que se pasa', () => {
  const sinRef = revisarPagos(50, [{ idFormaPago: 4, monto: 50, referencia: '' }], FORMAS_PAGO_PRUEBA);
  assert.equal(sinRef.errores[0], 'Escriba la referencia del voucher o la transferencia.');
  const pasa = revisarPagos(50, [{ idFormaPago: 1, monto: 60 }], FORMAS_PAGO_PRUEBA);
  assert.equal(pasa.errores[0], 'Los pagos pasan del total por $10.00.');
  assert.equal(pasa.falta, 0);
});

test('pago con tarjeta o transferencia: con la lista de bancos exige uno de ellos', () => {
  const bancos = [{ codigoCuenta: '1101030101' }, { codigoCuenta: '1101030103' }];
  const sinBanco = revisarPagos(50, [{ idFormaPago: 2, monto: 50, referencia: '004512' }], FORMAS_PAGO_PRUEBA, bancos);
  assert.equal(sinBanco.errores[0], 'Elija el banco del voucher o de la transferencia.');
  const otro = revisarPagos(50, [{ idFormaPago: 4, monto: 50, referencia: 'T-1', codigoCuentaBanco: '9999' }], FORMAS_PAGO_PRUEBA, bancos);
  assert.ok(otro.errores[0]);
  const bien = revisarPagos(50, [{ idFormaPago: 3, monto: 50, referencia: '7781', codigoCuentaBanco: '1101030103' }], FORMAS_PAGO_PRUEBA, bancos);
  assert.deepEqual(bien.errores, {});
  // El efectivo nunca lleva banco; y sin la lista (la API todavía no la da) no se pide
  assert.deepEqual(revisarPagos(50, [{ idFormaPago: 1, monto: 50 }], FORMAS_PAGO_PRUEBA, bancos).errores, {});
  assert.deepEqual(revisarPagos(50, [{ idFormaPago: 2, monto: 50, referencia: '1' }], FORMAS_PAGO_PRUEBA).errores, {});
});

test('revisarVenta: CCF sin NRC, línea sin empleado, descuento sin motivo', () => {
  const { campos } = revisarVenta({
    tipoDte: '03', cliente: { nit: '1', nrc: null }, descuento: 5,
    lineas: [{ idServicio: 1, precioUnitario: 10, cantidad: 1 }, { idProducto: 1, idEmpleado: 2, precioUnitario: 10, cantidad: 1 }],
  });
  assert.equal(campos.cliente, 'Para emitir crédito fiscal le falta: razón social, NRC, actividad económica, distrito, dirección. Complételo en su ficha de Clientes.');
  assert.equal(campos['empleado-0'], 'Elija quién lo realizó');
  assert.equal(campos['empleado-1'], undefined);
  assert.ok(campos.motivoDescuento);
});

test('revisarVenta: CCF sin cliente, y con la ficha completa no pide nada del cliente', () => {
  const lineas = [{ idServicio: 1, idEmpleado: 1, precioUnitario: 10, cantidad: 1 }];
  assert.equal(revisarVenta({ tipoDte: '03', cliente: null, lineas }).campos.cliente, 'El crédito fiscal necesita un cliente con NIT y NRC.');
  const completo = { razonSocial: 'Empresa, S.A.', nit: '1', nrc: '2', codActividad: '82300', idDistrito: 1, complemento: 'Calle 1' };
  assert.equal(revisarVenta({ tipoDte: '03', cliente: completo, lineas }).campos.cliente, undefined);
});

test('mock: cobrar sin caja falla; con caja da DTE y suma a la caja', () => {
  const venta = { tipoDte: '01', descuento: 0, detalle: [{ idServicio: 1, cantidad: 1, precioUnitario: 15, idEmpleado: 1 }], pagos: [{ idFormaPago: 1, monto: 15, montoRecibido: 20 }] };
  assert.throws(() => cobrarPrueba(venta), (e) => e.detalle.codigo === 'CAJA_CERRADA');
  const caja = abrirCajaPrueba({ fondoInicial: 20 });
  const r = cobrarPrueba(venta);
  assert.equal(r.cambio, 5);
  assert.match(r.dte.numeroControl, /^DTE-01-M001P001-\d{15}$/);
  assert.equal(r.dte.estado, 'PENDIENTE'); // sin transmitir no hay sello
  assert.equal(r.dte.selloRecibido, null);
  assert.equal(cajaActualPrueba().caja.efectivoEsperado, 35);
  assert.equal(cerrarCajaPrueba(caja.idCaja, { efectivoContado: 34 }).diferencia, -1);
});
