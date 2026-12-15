import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anticipoPropuesto, montoSujetoDe, depositadoDe, revisarLiquidacion, revisarEditable, liquidacionesIniciales } from '../js/mocks/liquidaciones.js';

const valida = {
  fecha: '2026-11-10', idProveedor: 5, numeroDocumento: 'LIQ-1', codigoGeneracion: 'a1b2c3d4-0000-4000-8000-000000000001', selloRecibido: null, periodoIva: '2026-11-01',
  montoLiquidado: 100, montoSujeto: 88.5, anticipoIva: 1.77, comisionTotal: 2, montoDepositado: 96.23, codigoCuentaBanco: '1101030101',
};

test('anticipo propuesto: 2 % de lo cobrado sin IVA', () => {
  for (const [cobrado, sujeto, anticipo] of [[113, 100, 2], [100, 88.5, 1.77], [842.5, 745.58, 14.91], [226.85, 200.75, 4.02]]) {
    assert.equal(montoSujetoDe(cobrado), sujeto);
    assert.equal(anticipoPropuesto(sujeto), anticipo);
  }
});

test('el depositado es cobrado menos anticipo y comisión', () => {
  assert.equal(depositadoDe(valida), 96.23);
  assert.equal(depositadoDe({ montoLiquidado: 615, anticipoIva: 10.89, comisionTotal: 9.9 }), 594.21);
});

test('si el depositado no cuadra es un conflicto (409); si cuadra, no', () => {
  assert.deepEqual(revisarLiquidacion(valida), { campos: {}, conflicto: null });
  assert.match(revisarLiquidacion({ ...valida, montoDepositado: 97 }).conflicto, /no cuadra/);
});

test('validaciones con las mismas claves del JSON', () => {
  const { campos } = revisarLiquidacion({ ...valida, montoLiquidado: 0, comisionTotal: -1, codigoGeneracion: 'abc', periodoIva: '2026-11-05', codigoCuentaBanco: '' });
  assert.deepEqual(Object.keys(campos).sort(), ['codigoCuentaBanco', 'codigoGeneracion', 'comisionTotal', 'montoLiquidado', 'periodoIva']);
  assert.match(revisarLiquidacion({ ...valida, anticipoIva: 1.234 }).campos.anticipoIva, /2 decimales/);
  assert.deepEqual(Object.keys(revisarLiquidacion({ ...valida, codigoGeneracion: null, selloRecibido: 'CORTO', montoSujeto: 101 }).campos).sort(), ['codigoGeneracion', 'montoSujeto', 'selloRecibido']);
  assert.deepEqual(revisarLiquidacion({ ...valida, selloRecibido: 'A1'.repeat(20) }).campos, {});
});

test('el anticipo es el 2 % exacto del monto sujeto, o 0', () => {
  assert.match(revisarLiquidacion({ ...valida, anticipoIva: 1.78, montoDepositado: 96.22 }).campos.anticipoIva, /2 %/);
  assert.deepEqual(revisarLiquidacion({ ...valida, anticipoIva: 0, montoDepositado: 98 }), { campos: {}, conflicto: null });
});

test('una liquidación contabilizada no se edita ni se borra', () => {
  const [contabilizada, pendiente] = liquidacionesIniciales('2026-11-27');
  assert.equal(contabilizada.contabilizada, true);
  assert.match(revisarEditable(contabilizada), /^La liquidación LIQ-.+ ya está contabilizada: borre el borrador o anule la partida primero$/);
  assert.equal(revisarEditable(pendiente), null);
});

test('los datos de prueba cuadran y hay una contabilizada', () => {
  const todas = liquidacionesIniciales('2026-11-27');
  assert.equal(todas.length, 3);
  for (const l of todas) assert.equal(l.montoDepositado, depositadoDe(l));
});
