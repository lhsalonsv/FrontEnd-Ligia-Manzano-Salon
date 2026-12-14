// npm test  (plazos, totales y revisiones de Facturación y su mock)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  numeroCorto, urlConsulta, sumarMeses, diaHabil, plazoAnulacion, plazoNotaCredito, conteos, filtrar,
  calcularNotaCredito, revisarAnulacion, revisarNotaCredito, enLetras, documentoReceptor, documentoParaFormulario,
  rechazoVencido,
} from '../js/utils/dte.js';
import { listarDtesPrueba, detalleDtePrueba, invalidarPrueba, notaCreditoPrueba, reintentarPrueba, reenviarPrueba, emitirNuevoPrueba } from '../js/mocks/facturacion.js';
import { abrirCajaPrueba, cobrarPrueba } from '../js/mocks/ventas.js';

test('numeroCorto y urlConsulta', () => {
  assert.equal(numeroCorto('DTE-01-M001P001-000000000000412'), 'DTE-01-…0412');
  assert.equal(
    urlConsulta({ ambiente: '00', codigoGeneracion: 'ABC', fecEmi: '2026-12-12' }),
    'https://admin.factura.gob.sv/consultaPublica?ambiente=00&codGen=ABC&fechaEmi=2026-12-12',
  );
});

test('sumarMeses recorta al último día del mes', () => {
  assert.equal(sumarMeses('2026-11-30', 3), '2027-02-28');
  assert.equal(sumarMeses('2026-12-12', 3), '2027-03-12');
  assert.equal(sumarMeses('2026-10-31', 4), '2027-02-28');
});

test('diaHabil salta fines de semana y asuetos', () => {
  assert.equal(diaHabil(2027, 1, 1), '2027-01-04'); // el 1 de enero es asueto y el 2 y 3 son fin de semana
  assert.equal(diaHabil(2027, 1, 10), '2027-01-15');
});

test('plazos de anulación y de nota de crédito', () => {
  assert.equal(plazoAnulacion('03', '2026-12-12'), '2027-01-15');
  assert.equal(plazoAnulacion('05', '2026-12-12'), '2027-01-15');
  assert.equal(plazoAnulacion('01', '2026-12-12'), '2027-03-12');
  assert.equal(plazoNotaCredito('2026-11-30'), '2027-02-28');
});

const docs = [
  { estado: 'PROCESADO', tipoDte: '01', receptorNombre: 'Carmen Aguilar', numeroControl: 'DTE-01-M001P001-000000000000412', codigoGeneracion: 'AAA-1' },
  { estado: 'RECHAZADO', tipoDte: '01', receptorNombre: null, numeroControl: 'DTE-01-M001P001-000000000000409', codigoGeneracion: 'BBB-2' },
  { estado: 'PROCESADO', tipoDte: '03', receptorNombre: 'Valeria Campos', numeroControl: 'DTE-03-M001P001-000000000000410', codigoGeneracion: 'CCC-3' },
];

test('conteos y filtrar', () => {
  assert.deepEqual(conteos(docs), { todas: 3, PENDIENTE: 0, PROCESADO: 2, RECHAZADO: 1, CONTINGENCIA: 0, INVALIDADO: 0 });
  assert.equal(filtrar(docs, { estado: 'PROCESADO' }).length, 2);
  assert.equal(filtrar(docs, { tipo: '03' }).length, 1);
  assert.equal(filtrar(docs, { texto: 'AGUILAR' }).length, 1);
  assert.equal(filtrar(docs, { texto: 'valería' }).length, 1);
  assert.equal(filtrar(docs, { texto: '409' })[0].estado, 'RECHAZADO');
  assert.equal(filtrar(docs, { texto: 'ccc-3' }).length, 1);
});

test('enLetras', () => {
  assert.equal(enLetras(91.5), 'NOVENTA Y UN DÓLARES CON 50/100');
  assert.equal(enLetras(1), 'UN DÓLAR CON 00/100');
  assert.equal(enLetras(0.05), 'CERO DÓLARES CON 05/100');
  assert.equal(enLetras(121), 'CIENTO VEINTIÚN DÓLARES CON 00/100');
  assert.equal(enLetras(100), 'CIEN DÓLARES CON 00/100');
  assert.equal(enLetras(1000), 'MIL DÓLARES CON 00/100');
  assert.equal(enLetras(21345.67), 'VEINTIÚN MIL TRESCIENTOS CUARENTA Y CINCO DÓLARES CON 67/100');
  assert.equal(enLetras(999999.99), 'NOVECIENTOS NOVENTA Y NUEVE MIL NOVECIENTOS NOVENTA Y NUEVE DÓLARES CON 99/100');
});

test('calcularNotaCredito: 1 de 4 a $50', () => {
  const lineas = [{ idDetalleVenta: 1, cantidad: 4, venta: 200 }, { idDetalleVenta: 2, cantidad: 1, venta: 10 }];
  const r = calcularNotaCredito(lineas, { 1: 1, 2: 0 });
  assert.equal(r.lineas.length, 1);
  assert.equal(r.lineas[0].monto, 50);
  assert.equal(r.lineas[0].cantidad, 1);
  assert.deepEqual([r.subtotal, r.iva, r.total], [50, 6.5, 56.5]);
});

const pagos = [{ idFormaPago: 1, pideReferencia: false }, { idFormaPago: 4, pideReferencia: true }];
const buenaAnulacion = {
  tipoAnulacion: 1, motivo: 'Datos de la clienta equivocados', solicitante: { nombre: 'Carmen Aguilar', tipoDocumento: '13', numDocumento: '00000001-8' },
  idClienteReemplazo: 2, clienteReemplazo: { nrc: null }, tipoDte: '01', idClienteOriginal: 1, reembolsos: [], pagos,
};

test('revisarAnulacion', () => {
  assert.deepEqual(revisarAnulacion(buenaAnulacion).campos, {});
  const mala = revisarAnulacion({ ...buenaAnulacion, tipoAnulacion: null, motivo: 'no', solicitante: { nombre: '', tipoDocumento: '13', numDocumento: '123' } }).campos;
  assert.deepEqual(Object.keys(mala).sort(), ['motivo', 'solicitante-nombre', 'solicitante-numero', 'tipoAnulacion']);
  assert.ok(revisarAnulacion({ ...buenaAnulacion, motivo: 'x'.repeat(201) }).campos.motivo);
  // DUI con el dígito verificador equivocado (Hacienda lo rechaza con 096)
  const duiMalo = { ...buenaAnulacion, solicitante: { ...buenaAnulacion.solicitante, numDocumento: '00000001-1' } };
  assert.match(revisarAnulacion(duiMalo).campos['solicitante-numero'], /no existe/);
  // NIT con o sin guiones
  const nit = (n) => revisarAnulacion({ ...buenaAnulacion, solicitante: { ...buenaAnulacion.solicitante, tipoDocumento: '36', numDocumento: n } }).campos;
  assert.deepEqual(nit('0614-010101-101-1'), {});
  assert.deepEqual(nit('06140101011011'), {});
  assert.ok(nit('0614-1')['solicitante-numero']);
});

test('revisarAnulacion: cliente del reemplazo', () => {
  assert.ok(revisarAnulacion({ ...buenaAnulacion, idClienteReemplazo: 1 }).campos.cliente); // igual al original
  assert.deepEqual(revisarAnulacion({ ...buenaAnulacion, idClienteReemplazo: null }).campos, {}); // consumidor final en factura
  assert.ok(revisarAnulacion({ ...buenaAnulacion, tipoDte: '03', idClienteReemplazo: null }).campos.cliente);
  assert.ok(revisarAnulacion({ ...buenaAnulacion, tipoDte: '03' }).campos.cliente); // sin NRC
  assert.deepEqual(revisarAnulacion({ ...buenaAnulacion, tipoDte: '03', clienteReemplazo: { nrc: '0000010' } }).campos, {});
});

test('revisarAnulacion: reembolsos con referencia', () => {
  const base = { ...buenaAnulacion, tipoAnulacion: 2, idClienteReemplazo: null };
  const campos = revisarAnulacion({ ...base, reembolsos: [{ idFormaPago: 1, referencia: '' }, { idFormaPago: 4, referencia: ' ' }] }).campos;
  assert.deepEqual(Object.keys(campos), ['reembolso-1']);
  assert.deepEqual(revisarAnulacion({ ...base, reembolsos: [{ idFormaPago: 4, referencia: 'TR-1' }] }).campos, {});
});

test('revisarNotaCredito', () => {
  const lineas = [{ idDetalleVenta: 1, cantidad: 4, acreditada: 1 }, { idDetalleVenta: 2, cantidad: 1, acreditada: 0 }];
  const ok = { motivo: 'Se canceló un peinado', lineas, seleccion: { 1: 2 }, reembolso: { idFormaPago: 4, referencia: 'TR-9' }, pagos };
  assert.deepEqual(revisarNotaCredito(ok).campos, {});
  assert.ok(revisarNotaCredito({ ...ok, motivo: 'no' }).campos.motivo);
  assert.ok(revisarNotaCredito({ ...ok, seleccion: {} }).campos.lineas);
  assert.ok(revisarNotaCredito({ ...ok, seleccion: { 1: 4 } }).campos['linea-0']); // solo quedan 3
  assert.ok(revisarNotaCredito({ ...ok, seleccion: { 1: 1.5 } }).campos['linea-0']);
  assert.ok(revisarNotaCredito({ ...ok, seleccion: { 1: -1 } }).campos['linea-0']);
  assert.ok(revisarNotaCredito({ ...ok, reembolso: { idFormaPago: 4, referencia: '' } }).campos.reembolso);
  assert.ok(revisarNotaCredito({ ...ok, reembolso: { idFormaPago: 9 } }).campos.reembolso);
});

// ---- Mock ----

const hoy = () => listarDtesPrueba({});
const usuario = { idUsuario: 1, nombreCompleto: 'Ligia Manzano' };

test('mock: escenarios iniciales', () => {
  const r = hoy();
  assert.ok(r.documentos.length >= 12);
  assert.equal(r.hacienda.enLinea, false);
  assert.equal(r.contingencia.documentos, 3);
  assert.equal(r.contingencia.fin, null);
  // la factura de hoy (en plazo) y un CCF de ayer al que ya se le pasaron las 24 h
  assert.equal(r.rechazados.length, 2);
  assert.equal(r.rechazados[0].descripcionMsg, 'El correo del receptor no tiene un formato válido');
  assert.equal(rechazoVencido(r.rechazados[0]), false);
  assert.equal(rechazoVencido(r.rechazados[1]), true);
  assert.equal(r.documentos.filter((d) => d.estado === 'INVALIDADO').length, 1);
  assert.equal(r.documentos.filter((d) => d.estado === 'CONTINGENCIA').length, 3);
  // los dos CCF de días anteriores y la factura vieja
  const buscado = listarDtesPrueba({ buscar: 'eventos' }).documentos.filter((d) => d.tipoDte === '03');
  assert.ok(buscado.length >= 3);
  const porBloqueo = buscado.map((d) => detalleDtePrueba(d.idDte, usuario)).filter((d) => d.fecEmi !== r.fecha);
  assert.ok(porBloqueo.some((d) => d.anulacion.bloqueo === 'TIENE_NC'));
  assert.ok(porBloqueo.some((d) => d.anulacion.bloqueo === 'FUERA_DE_PLAZO' && d.notaCredito.bloqueo === null));
});

test('mock: detalle con json completo', () => {
  const ccf = hoy().documentos.find((d) => d.tipoDte === '03');
  const d = detalleDtePrueba(ccf.idDte, usuario);
  assert.equal(d.selloRecibido.length, 40);
  assert.equal(d.json.identificacion.version, 4);
  assert.equal(d.json.resumen.tributos[0].codigo, '20');
  assert.equal(d.json.resumen.totalPagar, d.totalPagar);
  assert.equal(d.json.resumen.totalLetras, enLetras(d.totalPagar));
  assert.equal(d.json.emisor.descActividad, 'Peluquería y otros tratamientos de belleza');
  assert.equal(d.responsable.nombre, 'Ligia Manzano');
  assert.equal(d.anulacion.bloqueo, null);
  const factura = hoy().documentos.find((x) => x.tipoDte === '01' && x.estado === 'PROCESADO');
  const f = detalleDtePrueba(factura.idDte, usuario);
  assert.equal(f.json.identificacion.version, 2);
  assert.equal(f.json.resumen.totalIva, f.totalIva);
  assert.ok(f.json.cuerpoDocumento.every((l) => 'ivaItem' in l));
});

test('mock: anular exige caja abierta si devuelve dinero, nota de crédito y reemplazo', () => {
  const factura = hoy().documentos.find((x) => x.tipoDte === '01' && x.estado === 'PROCESADO');
  const cuerpo = { tipoAnulacion: 2, motivo: 'La clienta se arrepintió', solicitante: { nombre: 'Ana', tipoDocumento: '13', numDocumento: '00000001-8' }, reembolsos: [] };
  assert.throws(() => invalidarPrueba(factura.idDte, { ...cuerpo, motivo: '' }, usuario), (e) => e.estado === 400 && !!e.detalle.campos.motivo);
  assert.throws(() => invalidarPrueba(factura.idDte, cuerpo, usuario), (e) => e.estado === 409 && e.detalle.codigo === 'CAJA_CERRADA');
  abrirCajaPrueba({ fondoInicial: 50 }, 'Ligia');
  // Con contingencia activa Hacienda no responde
  assert.throws(() => invalidarPrueba(factura.idDte, cuerpo, usuario), (e) => e.estado === 503);
  reenviarPrueba(hoy().rechazados[0].idDte, null, usuario);
  assert.equal(reintentarPrueba().contingencia, null);
  assert.equal(hoy().hacienda.enLinea, true);
  assert.equal(hoy().documentos.filter((d) => d.estado === 'CONTINGENCIA').length, 0);
  assert.equal(hoy().rechazados.length, 1); // queda el CCF vencido: ese no se reenvía

  const ccf = hoy().documentos.find((d) => d.tipoDte === '03');
  const antes = detalleDtePrueba(ccf.idDte, usuario);
  const l = antes.lineas[0];
  const nc = notaCreditoPrueba(ccf.idDte, { motivo: 'Se canceló un peinado', lineas: [{ idDetalleVenta: l.idDetalleVenta, cantidad: 1 }], reembolso: { idFormaPago: 4, referencia: 'TR-1' } }, usuario);
  assert.equal(nc.tipoDte, '05');
  assert.equal(nc.relacionado.idDte, ccf.idDte);
  assert.equal(nc.json.documentoRelacionado[0].numeroDocumento, antes.codigoGeneracion);
  assert.equal(nc.totalGravada, l.venta / l.cantidad);
  assert.equal(detalleDtePrueba(ccf.idDte, usuario).lineas[0].acreditada, 1);
  assert.equal(detalleDtePrueba(ccf.idDte, usuario).anulacion.bloqueo, 'TIENE_NC');

  const anulada = invalidarPrueba(factura.idDte, { ...cuerpo, tipoAnulacion: 1, idClienteReemplazo: 2 }, usuario);
  assert.equal(anulada.estado, 'INVALIDADO');
  assert.equal(detalleDtePrueba(anulada.invalidacion.reemplazo.idDte, usuario).reemplazaA.idDte, factura.idDte);
  assert.throws(() => invalidarPrueba(factura.idDte, cuerpo, usuario), (e) => e.estado === 409 && e.detalle.codigo === 'ESTADO_INVALIDO');
});

test('rechazoVencido: a las 24 h exactas ya venció', () => {
  const rechazo = { corregirHasta: '2026-12-10T12:00:00-06:00' };
  assert.equal(rechazoVencido(rechazo, new Date('2026-12-10T11:59:59-06:00')), false);
  assert.equal(rechazoVencido(rechazo, new Date('2026-12-10T12:00:00-06:00')), true);
  assert.equal(rechazoVencido(null), false);
});

test('mock: un rechazado vencido no se reenvía: se emite uno nuevo para la misma venta', () => {
  const vencido = hoy().rechazados.find((r) => rechazoVencido(r));
  assert.throws(() => reenviarPrueba(vencido.idDte, null, usuario), (e) => e.estado === 409 && e.detalle.codigo === 'FUERA_DE_PLAZO');
  const nuevo = emitirNuevoPrueba(vencido.idDte, null, usuario);
  assert.equal(nuevo.estado, 'PROCESADO');
  assert.equal(nuevo.tipoDte, vencido.tipoDte);
  assert.equal(nuevo.totalPagar, vencido.totalPagar);
  assert.equal(nuevo.idVenta, vencido.idVenta);
  assert.notEqual(nuevo.codigoGeneracion, vencido.codigoGeneracion);
  assert.notEqual(nuevo.numeroControl, vencido.numeroControl);
  assert.equal(nuevo.reemplazaA.idDte, vencido.idDte);
  const viejo = detalleDtePrueba(vencido.idDte, usuario);
  assert.equal(viejo.estado, 'RECHAZADO');
  assert.equal(viejo.emitidoDeNuevo.idDte, nuevo.idDte);
  assert.ok(!hoy().rechazados.some((r) => r.idDte === vencido.idDte));
  assert.throws(() => emitirNuevoPrueba(vencido.idDte, null, usuario), (e) => e.estado === 409 && e.detalle.codigo === 'ESTADO_INVALIDO');
  assert.throws(() => emitirNuevoPrueba(nuevo.idDte, null, usuario), (e) => e.estado === 409 && e.detalle.codigo === 'ESTADO_INVALIDO');
});

test('mock: lo cobrado en el POS aparece en Facturación', () => {
  const dte = cobrarPrueba({ tipoDte: '01', idCliente: null, detalle: [{ idServicio: 1, cantidad: 1, precioUnitario: 12, idEmpleado: 1 }], pagos: [{ idFormaPago: 1, monto: 12 }] }).dte;
  const d = detalleDtePrueba(dte.idDte, usuario);
  assert.equal(d.numeroControl, dte.numeroControl);
  assert.equal(d.totalPagar, 12);
  assert.equal(d.estado, 'PENDIENTE');
  assert.equal(d.selloRecibido, null);
});

test('el DUI que va como NIT de 9 dígitos (como lo pide Hacienda) se muestra y se precarga como DUI', () => {
  assert.deepEqual(documentoReceptor({ tipoDocumento: '36', numDocumento: '071478420' }), { etiqueta: 'DUI', numero: '07147842-0' });
  assert.deepEqual(documentoReceptor({ nit: '06142401191020' }), { etiqueta: 'NIT', numero: '0614-240119-102-0' });
  assert.deepEqual(documentoReceptor({ tipoDocumento: '03', numDocumento: 'A1234567' }), { etiqueta: 'Pasaporte', numero: 'A1234567' });
  assert.equal(documentoReceptor({ tipoDocumento: null, numDocumento: null }), null);
  assert.deepEqual(documentoParaFormulario('36', '071478420'), { tipo: '13', numero: '07147842-0' });
  assert.deepEqual(documentoParaFormulario('36', '06142401191020'), { tipo: '36', numero: '06142401191020' });
  // desde el 10 dic el DUI va con tipo 13 y sin guion
  assert.deepEqual(documentoReceptor({ tipoDocumento: '13', numDocumento: '071478420' }), { etiqueta: 'DUI', numero: '07147842-0' });
  assert.deepEqual(documentoParaFormulario('13', '071478420'), { tipo: '13', numero: '07147842-0' });
  // el solicitante de una anulación puede venir así: NIT de 9 dígitos, con su verificador
  const anul = { tipoAnulacion: 2, motivo: 'La clienta se arrepintió', solicitante: { nombre: 'Ana', tipoDocumento: '36', numDocumento: '071478420' }, reembolsos: [] };
  assert.deepEqual(revisarAnulacion(anul).campos, {});
  assert.match(revisarAnulacion({ ...anul, solicitante: { ...anul.solicitante, numDocumento: '071478421' } }).campos['solicitante-numero'], /no existe/);
});
