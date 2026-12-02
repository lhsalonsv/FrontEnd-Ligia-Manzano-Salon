// npm test  (lectura del DTE del proveedor para "Registrar compra")
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { leerArchivoDte, datosDeDte, emparejar } from '../js/utils/dteCompra.js';

const linea = (n, codigo, descripcion, cantidad, precioUni, montoDescu = 0) => ({
  numItem: n, codigo, descripcion, cantidad, precioUni, montoDescu, ventaNoSuj: 0, ventaExenta: 0, ventaGravada: +(cantidad * precioUni - montoDescu).toFixed(2),
});
const ccf = () => ({
  identificacion: { version: 4, tipoDte: '03', numeroControl: 'DTE-03-M001P001-000000000000123', codigoGeneracion: 'abcdef12-0000-4000-8000-000000000001', fecEmi: '2026-12-01' },
  documentoRelacionado: null,
  emisor: { nit: '0000-000000-011-0', nrc: '00000-1', nombre: 'Aurora Distribuciones, S.A. de C.V.', nombreComercial: 'Distribuidora Aurora' },
  receptor: { nit: '06141203181025', nrc: '123456' },
  cuerpoDocumento: [
    linea(1, '7410000000123', 'Shampoo hidratante 400 ml', 10, 5, 5),
    linea(2, 'XX-1', 'SERUM  anti-frizz 50 ml', 4, 8.2),
    linea(3, 'ZZ-9', 'Producto que no existe', 3, 3.3333),
  ],
  resumen: { totalNoSuj: 0, totalExenta: 0, totalGravada: 85.67, ivaPerci1: 0, totalPagar: 96.81 },
});
const productos = [
  { idProducto: 1, codigo: '7410000000123', nombreProducto: 'Shampoo hidratante 400 ml' },
  { idProducto: 5, codigo: '7410000000205', nombreProducto: 'Sérum anti-frizz 50 ml' },
];

test('CCF: datos, costo con descuento y emparejado', () => {
  const d = datosDeDte(ccf());
  assert.equal(d.tipoDocumentoProveedor, 'CCF');
  assert.equal(d.codigoGeneracionProveedor, 'ABCDEF12-0000-4000-8000-000000000001');
  assert.equal(d.fechaCompra, '2026-12-01');
  assert.deepEqual(d.emisor, { nit: '00000000000110', nrc: '000001', nombre: 'Aurora Distribuciones, S.A. de C.V.', nombreComercial: 'Distribuidora Aurora', telefono: null, correo: null, direccion: null });
  assert.equal(d.receptorNit, '06141203181025');
  assert.equal(d.items[0].monto, 45); // 10 × 5 − 5 de descuento
  assert.equal(d.items[0].costoUnitario, 4.5);
  assert.equal(d.items[2].costoUnitario, 3.3333);
  const e = emparejar(d.items, productos);
  assert.deepEqual(e.map((i) => i.idProducto), [1, 5, null]); // código, nombre (tildes y espacios), sin emparejar
});

test('factura 01: los precios quedan con IVA como costo', () => {
  const dte = ccf();
  dte.identificacion.tipoDte = '01';
  dte.cuerpoDocumento = [linea(1, null, 'Shampoo hidratante 400 ml', 2, 11.3)];
  dte.receptor = { numDocumento: '012345678' };
  const d = datosDeDte(dte);
  assert.equal(d.tipoDocumentoProveedor, 'FACTURA');
  assert.equal(d.items[0].costoUnitario, 11.3);
  assert.equal(d.receptorNit, '012345678');
});

test('exentas, percepción y documento relacionado (NC)', () => {
  const dte = ccf();
  dte.identificacion.tipoDte = '05';
  dte.documentoRelacionado = [{ numeroDocumento: 'ABCDEF12-0000-4000-8000-000000000009' }];
  dte.resumen = { totalExenta: 10, totalNoSuj: 2.5, ivaPerci1: 1.5, totalPagar: 5 };
  dte.cuerpoDocumento = [{ ...linea(1, 'A', 'Algo', 1, 0), ventaGravada: 0, ventaExenta: 10 }];
  const d = datosDeDte(dte);
  assert.equal(d.tipoDocumentoProveedor, 'NC');
  assert.equal(d.exentas, 12.5);
  assert.equal(d.percepcion, true);
  assert.equal(d.relacionado, 'ABCDEF12-0000-4000-8000-000000000009');
  assert.equal(d.items[0].exento, true);
  assert.equal(d.items[0].monto, 10);
});

test('leerArchivoDte: JSON, firmado, envuelto y JWS', () => {
  const dte = ccf();
  assert.equal(leerArchivoDte(JSON.stringify(dte)).identificacion.tipoDte, '03');
  assert.equal(leerArchivoDte(JSON.stringify({ ...dte, firmaElectronica: 'x.y.z', selloRecibido: '2026ABC' })).identificacion.tipoDte, '03');
  assert.equal(leerArchivoDte(JSON.stringify({ dteJson: dte, estado: 'PROCESADO' })).identificacion.tipoDte, '03');
  assert.equal(leerArchivoDte(JSON.stringify({ documento: dte })).identificacion.tipoDte, '03');
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jws = `${b64({ alg: 'RS512' })}.${b64({ ...dte, emisor: { ...dte.emisor, nombre: 'Peñón, S.A.' } })}.firma`;
  assert.equal(leerArchivoDte(jws).emisor.nombre, 'Peñón, S.A.');
});

test('errores: no es un DTE y tipo no admitido', () => {
  for (const texto of ['hola', '{"a":1}', '[]', '']) assert.throws(() => leerArchivoDte(texto), { message: 'Este archivo no es una factura electrónica de Hacienda.' });
  const dte = ccf();
  dte.identificacion.tipoDte = '14';
  assert.throws(() => datosDeDte(dte), { message: 'Solo se cargan créditos fiscales, facturas y notas de crédito o débito.' });
});
