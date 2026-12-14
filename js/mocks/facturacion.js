/**
 * Facturación de prueba (DTE). Solo se usa con DATOS_PRUEBA.facturacion = true (js/config.js).
 * El estado vive en sessionStorage 'lms.prueba-facturacion'; sin sessionStorage (las pruebas de Node) queda en memoria.
 * Empieza con ~12 documentos de hoy (uno anulado, uno rechazado, tres en contingencia: Hacienda "no responde" desde hace ~50 min)
 * y tres de días anteriores (un crédito fiscal con nota de crédito, otro sin nota y una factura, los dos con el plazo de anular vencido).
 * Las respuestas tienen la forma de GET /api/dtes y GET /api/dtes/{id} (el `json` sigue los esquemas de Hacienda). Los errores son ErrorPrueba.
 * La sesión no se lee aquí (config.js necesita window): el servicio pasa `usuario`.
 */
import { CLIENTES_PRUEBA } from './clientes.js';
import { EMPLEADOS_PRUEBA } from './empleados.js';
import { SERVICIOS_PRUEBA } from './servicios.js';
import { PRODUCTOS_PRUEBA } from './inventario.js';
import { NEGOCIO_PRUEBA, EMPLEADO_DE_USUARIO } from './configuracion.js';
import { ACTIVIDADES_PRUEBA, DISTRITOS_PRUEBA } from './catalogos.js';
import { ErrorPrueba, FORMAS_PAGO_PRUEBA, cajaActualPrueba, tomarCorrelativoPrueba } from './ventas.js';
import { calcularVenta } from '../utils/venta.js';
import { centavos, sinIva } from '../utils/calculos.js';
import { fechaIso } from '../utils/formato.js';
import {
  TIPO_DOCUMENTO, enLetras, calcularNotaCredito, filtrar, plazoAnulacion, plazoNotaCredito, revisarAnulacion, revisarNotaCredito,
  rechazoVencido, numeroCorto,
} from '../utils/dte.js';

const CLAVE = 'lms.prueba-facturacion';
const IVA_PCT = 13;
const CORREO = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const dos = (n) => String(n).padStart(2, '0');
const horaDe = (d) => `${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())}`;
/** Fecha y hora locales de un Date (toISOString daría las de UTC). */
const local = (d = new Date()) => ({ fecha: fechaIso(d), hora: horaDe(d) });
const isoLocal = (fecha, hora) => `${fecha}T${hora}-06:00`;
/** Hace `min` minutos sin pasar a ayer: así los documentos "de hoy" siguen siendo de hoy de madrugada. */
const haceMin = (min) => new Date(Date.now() - Math.min(min, new Date().getHours() * 60 + new Date().getMinutes()) * 60000);
const sello = () => Array.from({ length: 40 }, () => 'ABCDEF0123456789'[Math.floor(Math.random() * 16)]).join('');
const numeroDe = (tipoDte, n) => `DTE-${tipoDte}-${NEGOCIO_PRUEBA.codEstable}${NEGOCIO_PRUEBA.codPuntoVenta}-${String(n).padStart(15, '0')}`;

const nombreEmpleada = (id) => {
  const e = EMPLEADOS_PRUEBA.find((x) => x.idEmpleado === Number(id));
  return e ? `${e.nombreEmpleado} ${e.apellido}` : null;
};
const nombreCliente = (c) => c.razonSocial ?? `${c.nombre} ${c.apellido ?? ''}`.trim();
const ubicacionDe = (idDistrito) => {
  const d = DISTRITOS_PRUEBA.find((x) => x.idDistrito === idDistrito);
  return d ? `${d.distrito}, ${d.municipio}, ${d.departamento}` : null;
};
const actividadDe = (cod) => ACTIVIDADES_PRUEBA.find((a) => a.codActividad === cod)?.descripcion ?? null;

/** Receptor como va en el json: factura sin cliente = todo null; crédito fiscal y nota llevan NIT. */
/** Dirección con distrito (división territorial vigente). ponytail: códigos fijos de ejemplo; la API los saca de tb_cat_distritos. */
const direccionDe = (complemento) => ({ departamento: '06', municipio: '23', distrito: '14', complemento });

/** Como la API (10 dic): el DUI va con tipo 13 y 9 dígitos sin guion; con guion Hacienda lo rechaza por formato. */
const documentoHacienda = (tipo, numero) => (tipo === '13' && numero
  ? { tipoDocumento: '13', numDocumento: String(numero).replace(/\D/g, '') }
  : { tipoDocumento: tipo || null, numDocumento: numero || null });

function receptorDe(tipoDte, c) {
  if (!c) return { tipoDocumento: null, numDocumento: null, nrc: null, nombre: null, codActividad: null, descActividad: null, direccion: null, telefono: null, correo: null };
  const comun = {
    nrc: c.nrc, nombre: nombreCliente(c), codActividad: c.codActividad, descActividad: actividadDe(c.codActividad),
    direccion: c.complemento ? direccionDe(c.complemento) : null, telefono: c.telefono, correo: c.correo,
  };
  // CCF: receptor.nit · NC: tipoDocumento 36 (NIT) + numDocumento, como pide fe-nc-v4
  if (tipoDte === '03') return { nit: c.nit, ...comun, nombreComercial: c.nombreComercial };
  if (tipoDte === '05') return { tipoDocumento: '36', numDocumento: c.nit, ...comun, nombreComercial: c.nombreComercial };
  return { ...documentoHacienda(c.tipoDocumento ?? (c.nit ? '36' : null), c.numDocumento ?? c.nit), ...comun };
}

/** Líneas del documento a partir de las del cobro: [{ idServicio|idProducto, cantidad, precioUnitario (con IVA), idEmpleado }]. */
function armarTotales(tipoDte, entradas, descuento) {
  const calculo = calcularVenta({ tipoDte, lineas: entradas, descuento, ivaPct: IVA_PCT });
  const lineas = entradas.map((e, i) => {
    const f = calculo.lineas[i];
    const servicio = e.idServicio ? SERVICIOS_PRUEBA.find((s) => s.idServicio === e.idServicio) : null;
    const producto = e.idProducto ? PRODUCTOS_PRUEBA.find((p) => p.idProducto === e.idProducto) : null;
    return {
      // codigo/descripcion vienen en la entrada cuando el producto o servicio es de la API (ventas de prueba en Vercel)
      tipo: e.idServicio ? 'SERVICIO' : 'PRODUCTO', codigo: e.codigo !== undefined ? e.codigo : (servicio ? servicio.codigo ?? null : producto.codigo), // un servicio sin código va null (1.11)
      descripcion: e.descripcion ?? (servicio ? servicio.nombreServicio : producto.nombreProducto), cantidad: e.cantidad,
      precioUni: tipoDte === '03' ? sinIva(e.precioUnitario, IVA_PCT) : e.precioUnitario, montoDescu: f.descuento,
      venta: tipoDte === '03' ? f.subtotalSinIva : f.total, empleado: nombreEmpleada(e.idEmpleado),
    };
  });
  return { lineas, totales: { gravada: tipoDte === '03' ? calculo.subtotalSinIva : calculo.total, iva: calculo.iva, total: calculo.total } };
}

const formaDe = (idFormaPago) => FORMAS_PAGO_PRUEBA.find((f) => f.idFormaPago === Number(idFormaPago));

/** Documento nuevo (todo lo que se guarda; el resto se calcula al responder). */
function nuevoDoc(e, d) {
  const tipoDte = d.tipoDte;
  const { lineas, totales } = armarTotales(tipoDte, d.entradas, d.descuento ?? 0);
  const idDte = ++e.ultimoDte;
  const estadoDte = d.estado ?? 'PROCESADO';
  const procesado = estadoDte === 'PROCESADO' || estadoDte === 'INVALIDADO';
  const cliente = d.cliente ?? null;
  const doc = {
    idDte, tipoDte, numeroControl: d.numeroControl ?? numeroDe(tipoDte, d.numero), codigoGeneracion: d.codigoGeneracion ?? crypto.randomUUID().toUpperCase(),
    estado: estadoDte, fecEmi: d.fecha, horEmi: d.hora, idVenta: d.idVenta ?? null, idDteRelacionado: null,
    idCliente: cliente?.idCliente ?? null, receptor: receptorDe(tipoDte, cliente), ubicacionReceptor: cliente ? ubicacionDe(cliente.idDistrito) : null,
    receptorCorreo: d.correo ?? cliente?.correo ?? null, correoEnviadoEn: null, cobradoPor: d.cobradoPor ?? null,
    selloRecibido: procesado ? d.sello ?? sello() : null, fhProcesamiento: procesado ? isoLocal(d.fecha, d.hora) : null,
    lineas: lineas.map((l, i) => ({ idDetalleVenta: idDte * 10 + i + 1, ...l })), totales,
    pagos: (d.pagos ?? [{ idFormaPago: d.forma ?? 1, monto: totales.total }]).map((p) => {
      const f = formaDe(p.idFormaPago);
      return { idFormaPago: f.idFormaPago, nombre: f.nombre, monto: Number(p.monto), pideReferencia: f.pideReferencia };
    }),
    invalidacion: null, reemplazaA: null, rechazo: null, observaciones: null,
  };
  if (doc.estado === 'PROCESADO' && doc.receptorCorreo) doc.correoEnviadoEn = isoLocal(d.fecha, d.hora);
  e.docs.push(doc);
  return doc;
}

/** Nota de crédito sobre un crédito fiscal: monto por línea proporcional a lo acreditado. */
function nuevaNota(e, ccf, seleccion, motivo, d, numero) {
  const calculo = calcularNotaCredito(ccf.lineas, seleccion, IVA_PCT);
  const { fecha, hora } = local(d);
  const nc = {
    ...structuredClone(ccf), idDte: ++e.ultimoDte, tipoDte: '05', numeroControl: numeroDe('05', numero), codigoGeneracion: crypto.randomUUID().toUpperCase(),
    estado: 'PROCESADO', fecEmi: fecha, horEmi: hora, idVenta: null, idDteRelacionado: ccf.idDte, correoEnviadoEn: null,
    selloRecibido: sello(), fhProcesamiento: isoLocal(fecha, hora), pagos: [], invalidacion: null, reemplazaA: null, rechazo: null, observaciones: motivo,
    // fe-nc-v4 identifica al receptor con tipoDocumento 36 + numDocumento (el CCF usa nit)
    receptor: (({ nit, ...resto }) => ({ tipoDocumento: '36', numDocumento: nit, ...resto }))(ccf.receptor),
    lineas: calculo.lineas.map(({ idDetalleVenta, tipo, codigo, descripcion, cantidad, precioUni, empleado, monto }) =>
      ({ idDetalleVenta, tipo, codigo, descripcion, cantidad, precioUni, montoDescu: 0, venta: monto, empleado })),
    totales: { gravada: calculo.subtotal, iva: calculo.iva, total: calculo.total },
  };
  e.docs.push(nc);
  return nc;
}

const S = (idServicio, cantidad, idEmpleado) => ({ idServicio, cantidad, idEmpleado, precioUnitario: SERVICIOS_PRUEBA.find((s) => s.idServicio === idServicio).precio });
const P = (idProducto, cantidad, idEmpleado) => ({ idProducto, cantidad, idEmpleado, precioUnitario: PRODUCTOS_PRUEBA.find((p) => p.idProducto === idProducto).precioVenta });
const cliente = (id) => CLIENTES_PRUEBA.find((c) => c.idCliente === Number(id)) ?? null;

function inicial() {
  const e = { docs: [], ultimoDte: 0, numero: 140, contingencia: null, hacienda: { enLinea: true, ultimoIntento: null, proximoIntento: null } };
  const cobrado = 'Ligia Manzano';
  const diaAtras = (dias) => { const f = new Date(); f.setDate(f.getDate() - dias); return f; };
  // El de ~40 días: el 15 de hace dos meses, así el plazo de anular ya venció pero la nota de crédito (3 meses) sigue vigente
  const hace40 = new Date(); hace40.setMonth(hace40.getMonth() - 2, 15);
  const viejo = (d, tipoDte, idCliente, entradas, forma) => {
    d.setHours(10, 30, 0);
    return nuevoDoc(e, { tipoDte, ...local(d), cliente: cliente(idCliente), entradas, forma, numero: e.numero++, cobradoPor: cobrado, idVenta: 800 + e.numero });
  };
  viejo(diaAtras(100), '01', 1, [S(8, 1, 2), P(1, 1, 2)], 1);
  viejo(hace40, '03', 10, [S(6, 2, 1)], 4);
  const ccf = viejo(diaAtras(20), '03', 10, [S(6, 4, 1), P(1, 2, 2)], 4);
  const nota = diaAtras(18); nota.setHours(11, 0, 0);
  nuevaNota(e, ccf, { [ccf.lineas[0].idDetalleVenta]: 1 }, 'Un peinado se canceló antes del evento.', nota, e.numero++);

  // [minutos atrás, tipo, cliente, líneas, forma de pago, estado]
  [
    [400, '01', 1, [S(7, 1, 1)], 1], [340, '01', null, [S(1, 1, 1)], 1], [290, '01', 2, [S(11, 1, 2), P(1, 1, 2)], 2],
    [240, '03', 10, [S(6, 4, 1), P(1, 2, 2)], 4], [200, '01', 3, [S(13, 1, 4)], 3], [180, '01', 5, [S(3, 1, 1)], 1, 'INVALIDADO'],
    [150, '01', null, [S(12, 1, 4), S(14, 1, 4)], 1], [105, '01', 6, [S(5, 1, 1)], 1], [60, '01', null, [S(2, 1, 2)], 1, 'RECHAZADO'],
    [45, '01', null, [P(1, 1, 3)], 1, 'CONTINGENCIA'], [30, '01', 4, [S(4, 1, 1)], 1, 'CONTINGENCIA'], [12, '01', null, [S(1, 1, 3)], 1, 'CONTINGENCIA'],
  ].forEach(([min, tipoDte, idCliente, entradas, forma, estado = 'PROCESADO']) => {
    const d = haceMin(min);
    const doc = nuevoDoc(e, { tipoDte, ...local(d), cliente: cliente(idCliente), entradas, forma, estado, numero: e.numero++, cobradoPor: cobrado, idVenta: 800 + e.numero });
    if (estado === 'INVALIDADO') {
      doc.invalidacion = {
        tipoAnulacion: 2, motivo: 'La clienta pidió que se le devolviera el dinero.', estado: 'PROCESADO', fecha: new Date(d.getTime() + 600000).toISOString(),
        responsable: cobrado, solicitante: nombreCliente(cliente(idCliente)), reemplazo: null,
      };
    }
    if (estado === 'RECHAZADO') {
      doc.receptorCorreo = doc.receptor.correo = 'clienta@correo';
      doc.rechazo = {
        descripcionMsg: 'El correo del receptor no tiene un formato válido',
        observaciones: ['[receptor.correo] El valor no cumple con el formato requerido.'],
        rechazadoEn: new Date(d.getTime() + 60000).toISOString(), corregirHasta: new Date(d.getTime() + 60000 + 86400000).toISOString(),
      };
    }
  });
  // Un CCF de hace dos días al que ya se le pasaron las 24 h: no se reenvía, se emite uno nuevo
  const antier = diaAtras(2); antier.setHours(16, 30, 0);
  const vencido = nuevoDoc(e, { tipoDte: '03', ...local(antier), cliente: cliente(10), entradas: [S(6, 1, 1)], forma: 4, estado: 'RECHAZADO', numero: e.numero++, cobradoPor: cobrado, idVenta: 800 + e.numero });
  vencido.rechazo = {
    descripcionMsg: 'NIT CONTRIBUYENTE NO EXISTE', observaciones: ['[receptor.nit] NIT CONTRIBUYENTE NO EXISTE'],
    rechazadoEn: new Date(antier.getTime() + 60000).toISOString(), corregirHasta: new Date(antier.getTime() + 60000 + 86400000).toISOString(),
  };
  e.contingencia = { inicio: new Date(Date.now() - 50 * 60000).toISOString(), tipoContingencia: 1 };
  e.hacienda = { enLinea: false, ultimoIntento: new Date(Date.now() - 2 * 60000).toISOString(), proximoIntento: new Date(Date.now() + 3 * 60000).toISOString() };
  return e;
}

let enMemoria = null;

function leer() {
  try {
    const texto = sessionStorage.getItem(CLAVE);
    if (texto) return JSON.parse(texto);
  } catch { /* sin sessionStorage: se usa la memoria */ }
  return (enMemoria ??= inicial());
}

function guardar(estado) {
  enMemoria = estado;
  try { sessionStorage.setItem(CLAVE, JSON.stringify(estado)); } catch { /* queda en memoria */ }
}

const buscarDoc = (e, id) => {
  const doc = e.docs.find((d) => d.idDte === Number(id));
  if (!doc) throw new ErrorPrueba(404, 'No encontramos ese documento.');
  return doc;
};

// ---- Lo que se calcula al responder ----

const resumenDe = (d) => ({
  idDte: d.idDte, tipoDte: d.tipoDte, numeroControl: d.numeroControl, codigoGeneracion: d.codigoGeneracion, estado: d.estado, fecEmi: d.fecEmi,
  horEmi: d.horEmi, receptorNombre: d.receptor.nombre ?? null, totalPagar: d.totales.total, idVenta: d.idVenta, idDteRelacionado: d.idDteRelacionado,
});

const notasDe = (e, doc) => e.docs.filter((d) => d.idDteRelacionado === doc.idDte && d.estado !== 'INVALIDADO');
const acreditada = (e, doc, linea) => notasDe(e, doc).flatMap((n) => n.lineas).filter((l) => l.idDetalleVenta === linea.idDetalleVenta).reduce((s, l) => s + l.cantidad, 0);

function anulacionDe(e, doc) {
  const hasta = doc.selloRecibido ? plazoAnulacion(doc.tipoDte, doc.fhProcesamiento.slice(0, 10)) : null;
  let bloqueo = null;
  if (doc.estado === 'INVALIDADO') bloqueo = 'ANULADO';
  else if (doc.tipoDte === '05') bloqueo = 'NOTA_CREDITO';
  else if (!doc.selloRecibido) bloqueo = 'SIN_SELLO';
  else if (notasDe(e, doc).length) bloqueo = 'TIENE_NC';
  else if (fechaIso() > hasta) bloqueo = 'FUERA_DE_PLAZO';
  return { hasta, bloqueo };
}

function notaCreditoDe(e, doc) {
  if (doc.tipoDte !== '03') return null;
  const hasta = plazoNotaCredito(doc.fecEmi);
  let bloqueo = null;
  if (doc.estado === 'INVALIDADO') bloqueo = 'ANULADO';
  else if (!doc.selloRecibido) bloqueo = 'SIN_SELLO';
  else if (fechaIso() > hasta) bloqueo = 'FUERA_DE_PLAZO';
  else if (doc.lineas.every((l) => l.cantidad - acreditada(e, doc, l) <= 0)) bloqueo = 'TODO_ACREDITADO';
  return { hasta, bloqueo };
}

/**
 * El documento como lo piden los esquemas oficiales (svfe-json-schemas, jul 2026): fe-f-v2, fe-ccf-v4 y fe-nc-v4.
 * Validado con scratchpad/validar/validar_dte.mjs. Lo que se entrega agrega firmaElectronica y selloRecibido (fuera del esquema).
 */
function jsonDe(doc, ccf) {
  const esFactura = doc.tipoDte === '01';
  const esNota = doc.tipoDte === '05';
  const { gravada, iva, total } = doc.totales;
  const cuerpoDocumento = doc.lineas.map((l, i) => ({
    numItem: i + 1, tipoItem: l.tipo === 'SERVICIO' ? 2 : 1, numeroDocumento: esNota ? ccf.codigoGeneracion : null, cantidad: l.cantidad,
    codigo: l.codigo, codTributo: null, uniMedida: l.tipo === 'SERVICIO' ? 99 : 59, descripcion: l.descripcion, precioUni: l.precioUni,
    montoDescu: l.montoDescu, ventaNoSuj: 0, ventaExenta: 0, ventaGravada: l.venta, tributos: esFactura ? null : ['20'], noGravado: 0,
    ...(esFactura && { psv: 0, ivaItem: centavos(l.venta - sinIva(l.venta, IVA_PCT)) }),
    ...(doc.tipoDte === '03' && { psv: 0 }),
    ...(esNota && { ivaPerci: 0, totalIva: 0, ivaRete: 0 }), // NC: el IVA va solo en el tributo 20 (API f1d6f26, 11 dic)
  }));
  const tributos = esFactura ? null : [{ codigo: '20', descripcion: 'Impuesto al Valor Agregado 13%', valor: iva }];
  const comunes = { totalNoSuj: 0, totalExenta: 0, totalGravada: gravada, subTotalVentas: gravada, totalDescu: 0, tributos };
  const pagos = doc.pagos.map((p) => ({ codigo: formaDe(p.idFormaPago).codFormaPagoMh, montoPago: p.monto, referencia: null, plazo: null, periodo: null }));
  const resumen = esNota
    ? { ...comunes, montoTotalOperacion: total, ivaPerci: 0, totalIva: 0, ivaRete: 0, totalNoGravado: 0, totalPagar: total, totalLetras: enLetras(total),
      condicionOperacion: 1, observaciones: doc.observaciones ?? null, codigoRetencionMH: null }
    : { ...comunes, descuNoSuj: 0, descuExenta: 0, descuGravada: 0, porcentajeDescuento: 0, subTotal: gravada,
      ...(esFactura ? { ivaRete: 0 } : { ivaPerci: 0, ivaRete: 0 }), montoTotalOperacion: total, totalNoGravado: 0, totalPagar: total,
      totalLetras: enLetras(total), ...(esFactura && { totalIva: iva }), saldoFavor: 0, condicionOperacion: 1, pagos, numPagoElectronico: null,
      observaciones: doc.observaciones ?? null };
  const emisor = NEGOCIO_PRUEBA;
  return {
    identificacion: {
      version: esFactura ? 2 : 4, ambiente: emisor.ambiente, tipoDte: doc.tipoDte, numeroControl: doc.numeroControl, codigoGeneracion: doc.codigoGeneracion,
      tipoModelo: doc.estado === 'CONTINGENCIA' ? 2 : 1, tipoOperacion: doc.estado === 'CONTINGENCIA' ? 2 : 1,
      tipoContingencia: doc.estado === 'CONTINGENCIA' ? 1 : null, motivoContin: null, fecEmi: doc.fecEmi, horEmi: doc.horEmi, tipoMoneda: 'USD',
      ...(esNota && { fusion: null }),
    },
    documentoRelacionado: esNota ? [{ tipoDocumento: '03', tipoGeneracion: 2, numeroDocumento: ccf.codigoGeneracion, fechaEmision: ccf.fecEmi }] : null,
    emisor: {
      nit: emisor.nit, nrc: emisor.nrc, nombre: emisor.nombre, codActividad: emisor.codActividad, descActividad: actividadDe(emisor.codActividad),
      nombreComercial: emisor.nombreComercial, direccion: direccionDe(emisor.complemento), telefono: emisor.telefono, correo: emisor.correo,
      ...(!esNota && { codEstable: emisor.codEstable, codPuntoVenta: emisor.codPuntoVenta }),
    },
    receptor: doc.receptor,
    ...(!esNota && { otrosDocumentos: null }),
    ventaTercero: null, cuerpoDocumento, resumen, apendice: null,
    firmaElectronica: `eyJhbGciOiJSUzUxMiJ9.${doc.codigoGeneracion}`, selloRecibido: doc.selloRecibido,
  };
}

function responsableDe(usuario) {
  if (!usuario) return null;
  const idEmpleado = EMPLEADO_DE_USUARIO[usuario.idUsuario];
  const empleado = EMPLEADOS_PRUEBA.find((x) => x.idEmpleado === idEmpleado);
  return { nombre: empleado ? `${empleado.nombreEmpleado} ${empleado.apellido}` : usuario.nombreCompleto, tipoDocumento: '13', numDocumento: empleado?.dui ?? '00000000-0' };
}

function detalleDe(e, doc, usuario) {
  const ccf = doc.idDteRelacionado ? e.docs.find((d) => d.idDte === doc.idDteRelacionado) : null;
  const esCcf = doc.tipoDte === '03';
  return structuredClone({
    ...resumenDe(doc), idCliente: doc.idCliente ?? null, ambiente: NEGOCIO_PRUEBA.ambiente, selloRecibido: doc.selloRecibido, fhProcesamiento: doc.fhProcesamiento,
    receptorCorreo: doc.receptorCorreo, correoEnviadoEn: doc.correoEnviadoEn, cobradoPor: doc.cobradoPor,
    totalGravada: doc.totales.gravada, totalIva: doc.totales.iva, ivaRetenido: 0,
    lineas: doc.lineas.map((l) => ({ ...l, acreditada: esCcf ? acreditada(e, doc, l) : 0 })), pagos: doc.pagos,
    anulacion: anulacionDe(e, doc), notaCredito: notaCreditoDe(e, doc),
    notasCredito: esCcf ? e.docs.filter((d) => d.idDteRelacionado === doc.idDte).map((n) => ({ idDte: n.idDte, numeroControl: n.numeroControl, estado: n.estado, fecEmi: n.fecEmi, totalPagar: n.totales.total })) : [],
    relacionado: ccf && { idDte: ccf.idDte, tipoDte: ccf.tipoDte, numeroControl: ccf.numeroControl, codigoGeneracion: ccf.codigoGeneracion, fecEmi: ccf.fecEmi },
    invalidacion: doc.invalidacion, reemplazaA: doc.reemplazaA, emitidoDeNuevo: doc.emitidoDeNuevo ?? null, rechazo: doc.rechazo, responsable: responsableDe(usuario),
    ubicacion: { emisor: ubicacionDe(NEGOCIO_PRUEBA.idDistrito), receptor: doc.ubicacionReceptor }, json: jsonDe(doc, ccf),
  });
}

const contingenciaDe = (e) => {
  if (!e.contingencia) return null;
  const pendientes = e.docs.filter((d) => d.estado === 'CONTINGENCIA');
  return {
    ...e.contingencia, fin: null, motivo: null, documentos: pendientes.length, total: centavos(pendientes.reduce((s, d) => s + d.totales.total, 0)),
    eventoRecibido: null, venceEvento: null, venceLote: null,
  };
};

const masReciente = (a, b) => `${b.fecEmi}${b.horEmi}`.localeCompare(`${a.fecEmi}${a.horEmi}`) || b.idDte - a.idDte;

// ---- Lecturas ----

export function listarDtesPrueba({ desde, hasta, buscar } = {}) {
  const e = leer();
  const texto = String(buscar ?? '').trim();
  desde = texto ? null : desde || fechaIso();
  hasta = texto ? null : hasta || desde;
  if (desde > hasta) throw new ErrorPrueba(400, 'Revise las fechas.', { campos: { desde: 'Debe ser antes de «hasta».' } });
  const todos = e.docs.map(resumenDe);
  const documentos = (texto.length >= 3 ? filtrar(todos, { texto }) : todos.filter((d) => d.fecEmi >= desde && d.fecEmi <= hasta))
    .sort(masReciente).slice(0, texto ? 50 : undefined);
  const rechazados = e.docs.filter((d) => d.estado === 'RECHAZADO' && !d.emitidoDeNuevo).sort(masReciente)
    .map((d) => ({ ...resumenDe(d), descripcionMsg: d.rechazo.descripcionMsg, observaciones: d.rechazo.observaciones, rechazadoEn: d.rechazo.rechazadoEn, corregirHasta: d.rechazo.corregirHasta }));
  return structuredClone({ fecha: desde === hasta ? desde : null, desde, hasta, documentos, hacienda: e.hacienda, contingencia: contingenciaDe(e), rechazados });
}

export const detalleDtePrueba = (id, usuario) => { const e = leer(); return detalleDe(e, buscarDoc(e, id), usuario); };

// ---- Escrituras ----

const sinHacienda = () => new ErrorPrueba(503, 'Hacienda no responde. No se cambió nada; intenta de nuevo en unos minutos.', { codigo: 'HACIENDA_SIN_RESPUESTA' });
const cajaCerrada = () => new ErrorPrueba(409, 'Abra la caja para devolver el dinero.', { codigo: 'CAJA_CERRADA' });

export function invalidarPrueba(id, cuerpo, usuario) {
  const e = leer();
  const doc = buscarDoc(e, id);
  const { bloqueo } = anulacionDe(e, doc);
  if (bloqueo === 'FUERA_DE_PLAZO') throw new ErrorPrueba(409, 'Ya venció el plazo para anular este documento.', { codigo: bloqueo });
  if (bloqueo === 'TIENE_NC') throw new ErrorPrueba(409, 'Tiene una nota de crédito vigente.', { codigo: bloqueo });
  if (bloqueo) throw new ErrorPrueba(409, 'Este documento no se puede anular.', { codigo: 'ESTADO_INVALIDO' });
  const tipo = Number(cuerpo.tipoAnulacion);
  const idNuevo = Number(cuerpo.idClienteReemplazo) || null;
  const { campos } = revisarAnulacion({ ...cuerpo, idClienteReemplazo: idNuevo, clienteReemplazo: cliente(idNuevo), tipoDte: doc.tipoDte, idClienteOriginal: doc.idCliente, pagos: doc.pagos });
  if (Object.keys(campos).length) throw new ErrorPrueba(400, 'Revise los datos de la anulación.', { campos });
  if (tipo === 2 && !cajaActualPrueba().caja) throw cajaCerrada();
  if (e.contingencia) throw sinHacienda();
  const ahora = new Date();
  let reemplazo = null;
  if (tipo === 1) {
    const nuevo = cliente(idNuevo);
    const { fecha, hora } = local(ahora);
    reemplazo = {
      ...structuredClone(doc), idDte: ++e.ultimoDte, numeroControl: numeroDe(doc.tipoDte, tomarCorrelativoPrueba()), codigoGeneracion: crypto.randomUUID().toUpperCase(),
      estado: 'PROCESADO', fecEmi: fecha, horEmi: hora, idCliente: nuevo?.idCliente ?? null, receptor: receptorDe(doc.tipoDte, nuevo),
      ubicacionReceptor: nuevo ? ubicacionDe(nuevo.idDistrito) : null, receptorCorreo: nuevo?.correo ?? null, correoEnviadoEn: null,
      selloRecibido: sello(), fhProcesamiento: isoLocal(fecha, hora), reemplazaA: { idDte: doc.idDte, numeroControl: doc.numeroControl }, invalidacion: null,
    };
    e.docs.push(reemplazo);
  }
  doc.estado = 'INVALIDADO';
  doc.invalidacion = {
    tipoAnulacion: tipo, motivo: cuerpo.motivo.trim(), estado: 'PROCESADO', fecha: ahora.toISOString(), responsable: responsableDe(usuario)?.nombre ?? '',
    solicitante: cuerpo.solicitante.nombre.trim(), reemplazo: reemplazo && { idDte: reemplazo.idDte, numeroControl: reemplazo.numeroControl },
  };
  guardar(e);
  return detalleDe(e, doc, usuario);
}

export function notaCreditoPrueba(id, cuerpo, usuario) {
  const e = leer();
  const doc = buscarDoc(e, id);
  const permiso = notaCreditoDe(e, doc);
  if (!permiso) throw new ErrorPrueba(409, 'Solo se emiten notas de crédito sobre un crédito fiscal.', { codigo: 'ESTADO_INVALIDO' });
  if (permiso.bloqueo === 'FUERA_DE_PLAZO') throw new ErrorPrueba(409, 'Ya venció el plazo para la nota de crédito.', { codigo: permiso.bloqueo });
  if (permiso.bloqueo) throw new ErrorPrueba(409, 'Este crédito fiscal no admite una nota de crédito.', { codigo: 'ESTADO_INVALIDO' });
  const seleccion = Object.fromEntries((cuerpo.lineas ?? []).map((l) => [l.idDetalleVenta, Number(l.cantidad)]));
  const lineas = doc.lineas.map((l) => ({ ...l, acreditada: acreditada(e, doc, l) }));
  const { campos } = revisarNotaCredito({ motivo: cuerpo.motivo, lineas, seleccion, reembolso: cuerpo.reembolso, pagos: doc.pagos });
  if (Object.keys(campos).length) throw new ErrorPrueba(400, 'Revise los datos de la nota de crédito.', { campos });
  if (!cajaActualPrueba().caja) throw cajaCerrada();
  if (e.contingencia) throw sinHacienda();
  const nc = nuevaNota(e, doc, seleccion, cuerpo.motivo.trim(), new Date(), tomarCorrelativoPrueba());
  guardar(e);
  return detalleDe(e, nc, usuario);
}

export function correoPrueba(id, correo) {
  const e = leer();
  const doc = buscarDoc(e, id);
  if (!['PROCESADO', 'CONTINGENCIA'].includes(doc.estado)) throw new ErrorPrueba(409, 'Este documento no se puede enviar por correo.', { codigo: 'ESTADO_INVALIDO' });
  const destino = String(correo ?? doc.receptorCorreo ?? '').trim();
  if (!CORREO.test(destino)) throw new ErrorPrueba(400, 'Revise el correo.', { campos: { correo: 'Escriba un correo válido, como nombre@correo.com.' } });
  doc.receptorCorreo = destino;
  doc.correoEnviadoEn = new Date().toISOString();
  guardar(e);
  return { correoEnviadoEn: doc.correoEnviadoEn, correo: destino };
}

/** Los 400 del receptor de reenviar y emitir-nuevo; si viene, lo pone en `doc`. */
function aplicarReceptor(doc, receptor) {
  if (receptor) {
    const campos = {};
    // Factura a consumidor final (menos de $25,000): nombre y documento son opcionales, pero tipo y número van juntos
    const opcional = doc.tipoDte === '01';
    const numero = String(receptor.numDocumento ?? '').trim();
    if (!opcional && !String(receptor.nombre ?? '').trim()) campos['receptor-nombre'] = 'Escriba el nombre.';
    if ((!opcional || numero) && !TIPO_DOCUMENTO[receptor.tipoDocumento]) campos['receptor-tipo'] = 'Elija el tipo de documento.';
    if ((!opcional || receptor.tipoDocumento) && !numero) campos['receptor-numero'] = 'Escriba el número de documento.';
    if (receptor.correo && !CORREO.test(receptor.correo)) campos['receptor-correo'] = 'Escriba un correo válido, como nombre@correo.com.';
    if (Object.keys(campos).length) throw new ErrorPrueba(400, 'Revise los datos de la clienta.', { campos });
  }
  if (receptor) {
    Object.assign(doc.receptor, { nombre: String(receptor.nombre ?? '').trim() || null, ...documentoHacienda(receptor.tipoDocumento, String(receptor.numDocumento ?? '').trim()), correo: receptor.correo || null });
    doc.receptorCorreo = receptor.correo || null;
  } else {
    doc.receptor.correo = doc.receptorCorreo = null;
  }
}

export function reenviarPrueba(id, receptor, usuario) {
  const e = leer();
  const doc = buscarDoc(e, id);
  if (doc.estado !== 'RECHAZADO') throw new ErrorPrueba(409, 'Solo se reenvían los documentos rechazados.', { codigo: 'ESTADO_INVALIDO' });
  if (rechazoVencido(doc.rechazo)) throw new ErrorPrueba(409, 'Venció el plazo para corregir este documento (24 h).', { codigo: 'FUERA_DE_PLAZO' });
  aplicarReceptor(doc, receptor);
  const { fecha, hora } = local();
  Object.assign(doc, { estado: 'PROCESADO', selloRecibido: sello(), fhProcesamiento: isoLocal(fecha, hora), rechazo: null });
  guardar(e);
  return detalleDe(e, doc, usuario);
}

/** Rechazado vencido: otro documento (otro código y número) para la misma venta; el rechazado queda con emitidoDeNuevo. */
export function emitirNuevoPrueba(id, receptor, usuario) {
  const e = leer();
  const doc = buscarDoc(e, id);
  if (doc.estado !== 'RECHAZADO') throw new ErrorPrueba(409, 'Solo se emite de nuevo un documento rechazado.', { codigo: 'ESTADO_INVALIDO' });
  if (doc.tipoDte === '05') throw new ErrorPrueba(409, 'Una nota de crédito no se emite de nuevo.', { codigo: 'ESTADO_INVALIDO' });
  if (doc.emitidoDeNuevo) throw new ErrorPrueba(409, `Ya se emitió de nuevo como ${numeroCorto(doc.emitidoDeNuevo.numeroControl)}.`, { codigo: 'ESTADO_INVALIDO' });
  if (!rechazoVencido(doc.rechazo)) throw new ErrorPrueba(409, 'Todavía está a tiempo de corregirlo: use «Corregir y reenviar».', { codigo: 'EN_PLAZO' });
  const { fecha, hora } = local();
  const nuevo = {
    ...structuredClone(doc), idDte: ++e.ultimoDte, numeroControl: numeroDe(doc.tipoDte, tomarCorrelativoPrueba()), codigoGeneracion: crypto.randomUUID().toUpperCase(),
    estado: 'PROCESADO', fecEmi: fecha, horEmi: hora, selloRecibido: sello(), fhProcesamiento: isoLocal(fecha, hora), correoEnviadoEn: null,
    rechazo: null, reemplazaA: { idDte: doc.idDte, numeroControl: doc.numeroControl }, emitidoDeNuevo: null, invalidacion: null,
  };
  aplicarReceptor(nuevo, receptor);
  if (doc.tipoDte === '03') {
    // En la prueba, la ficha «corregida» es la del cliente: el NIT inventado del rechazado ya no viaja
    const ficha = cliente(doc.idCliente);
    if (ficha) Object.assign(nuevo, { receptor: receptorDe(doc.tipoDte, ficha), receptorCorreo: ficha.correo ?? null });
  }
  e.docs.push(nuevo);
  doc.emitidoDeNuevo = { idDte: nuevo.idDte, numeroControl: nuevo.numeroControl };
  guardar(e);
  return detalleDe(e, nuevo, usuario);
}

export function reintentarPrueba() {
  const e = leer();
  const { fecha, hora } = local();
  for (const d of e.docs.filter((x) => x.estado === 'CONTINGENCIA')) {
    Object.assign(d, { estado: 'PROCESADO', selloRecibido: sello(), fhProcesamiento: isoLocal(fecha, hora) });
  }
  e.contingencia = null;
  e.hacienda = { enLinea: true, ultimoIntento: new Date().toISOString(), proximoIntento: null };
  guardar(e);
  return structuredClone({ hacienda: e.hacienda, contingencia: null });
}

/** Lo cobrado en el POS (cobrarPrueba): queda como documento del día, PENDIENTE hasta que se transmita. Devuelve el idDte para la respuesta. */
export function registrarVentaPrueba({ idVenta, dte, cliente: receptor, lineas, descuento, pagos, cobradoPor }) {
  const e = leer();
  const doc = nuevoDoc(e, {
    tipoDte: dte.tipoDte, fecha: dte.fecEmi, hora: dte.horEmi, cliente: receptor, entradas: lineas, descuento, pagos, idVenta, cobradoPor,
    numeroControl: dte.numeroControl, codigoGeneracion: dte.codigoGeneracion, sello: dte.selloRecibido, estado: dte.estado,
  });
  guardar(e);
  return { idDte: doc.idDte };
}
