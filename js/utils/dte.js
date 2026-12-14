/**
 * dte.js — Ligia Manzano Salón
 * Nombres, plazos y revisiones de Facturación (tb_dtes, tb_dtes_invalidaciones, tb_nc_detalle). Puro, sin DOM.
 * El backend hace lo mismo y es el que vale (la API manda el plazo real en `anulacion.hasta`). Prueba: npm test
 */
import { centavos } from './calculos.js';
import { duiValido, DUI_INVALIDO, nitConGuiones } from './formato.js';

export const NOMBRE_DTE = { '01': 'Factura', '03': 'Crédito fiscal', '05': 'Nota de crédito' };
export const ESTADO_DTE = { PENDIENTE: 'Pendiente', PROCESADO: 'Aceptada', RECHAZADO: 'Rechazada', CONTINGENCIA: 'En contingencia', INVALIDADO: 'Anulada' };
/** CAT-022 */
export const TIPO_DOCUMENTO = { '13': 'DUI', '36': 'NIT', '03': 'Pasaporte', '02': 'Carnet de residente', '37': 'Otro' };
/** CAT-005, en palabras simples */
export const TIPO_CONTINGENCIA = {
  1: 'Falla del sistema de Hacienda', 2: 'Falla del sistema del salón', 3: 'Sin internet en el salón',
  4: 'Sin energía eléctrica en el salón', 5: 'Otro motivo',
};
/** CAT-024 */
export const TIPO_ANULACION = { 1: 'Error en la información del documento', 2: 'Rescindir de la operación realizada' };

/** 'DTE-01-M001P001-000000000000412' → 'DTE-01-…0412' */
export const numeroCorto = (numeroControl) => `${String(numeroControl).slice(0, 6)}-…${String(numeroControl).slice(-4)}`;

/** Enlace de la consulta pública de Hacienda (Manual Técnico); también es el del QR. */
/**
 * Documento del receptor para mostrarlo. El CCF trae `nit`; la factura y la NC, `tipoDocumento` + `numDocumento`.
 * El DUI de la factura va con tipo 13 y 9 dígitos sin guion (API, 10 dic; antes iba como NIT 36 de 9 dígitos): los dos
 * se muestran como DUI 00000000-0. null si no trae documento.
 */
const duiConGuion = (numero) => {
  const d = String(numero ?? '').replace(/\D/g, '');
  return d.length === 9 ? `${d.slice(0, 8)}-${d.slice(8)}` : null;
};

export function documentoReceptor(r) {
  if (r?.tipoDocumento === '13' && duiConGuion(r.numDocumento)) return { etiqueta: 'DUI', numero: duiConGuion(r.numDocumento) };
  const nit = r?.nit ?? (r?.tipoDocumento === '36' ? r.numDocumento : null);
  if (nit) return { etiqueta: String(nit).replace(/\D/g, '').length === 9 ? 'DUI' : 'NIT', numero: nitConGuiones(nit) };
  return r?.numDocumento ? { etiqueta: TIPO_DOCUMENTO[r.tipoDocumento] ?? 'Documento', numero: r.numDocumento } : null;
}

/**
 * Tipo y número para precargar un formulario (anular, corregir): el DUI (13 sin guion, o el NIT 36 de 9 dígitos de antes
 * del 10 dic) vuelve a DUI con guion, que es como se escribe en pantalla; la API le quita el guion al mandarlo.
 */
export function documentoParaFormulario(tipo, numero) {
  const dui = (tipo === '13' || tipo === '36') && duiConGuion(numero);
  return dui ? { tipo: '13', numero: dui } : { tipo: tipo ?? '', numero: numero ?? '' };
}

export const urlConsulta = ({ ambiente, codigoGeneracion, fecEmi }) =>
  `https://admin.factura.gob.sv/consultaPublica?ambiente=${ambiente}&codGen=${codigoGeneracion}&fechaEmi=${fecEmi}`;

const dos = (n) => String(n).padStart(2, '0');
const partes = (fecha) => fecha.split('-').map(Number);

/** Misma fecha n meses después, recortada al último día del mes: 2026-11-30 + 3 → 2027-02-28. */
export function sumarMeses(fecha, n) {
  const [a, m, d] = partes(fecha);
  const destino = new Date(Date.UTC(a, m - 1 + n, 1));
  const ultimo = new Date(Date.UTC(destino.getUTCFullYear(), destino.getUTCMonth() + 1, 0)).getUTCDate();
  return `${destino.getUTCFullYear()}-${dos(destino.getUTCMonth() + 1)}-${dos(Math.min(d, ultimo))}`;
}

const ASUETOS = ['01-01', '05-01', '05-10', '06-17', '08-06', '09-15', '11-02', '12-25'];

/**
 * 'AAAA-MM-DD' del n-ésimo día hábil del mes (lunes a viernes, sin asuetos fijos). mes: 1 a 12.
 * ponytail: sin Semana Santa ni asuetos móviles; la API calcula el plazo real (anulacion.hasta) y este solo lo usan los datos de prueba.
 */
export function diaHabil(anio, mes, n) {
  let contados = 0;
  for (let d = 1; d <= 31; d++) {
    const f = new Date(Date.UTC(anio, mes - 1, d));
    if (f.getUTCMonth() !== mes - 1) break;
    const dia = f.getUTCDay();
    if (dia === 0 || dia === 6 || ASUETOS.includes(`${dos(mes)}-${dos(d)}`)) continue;
    if (++contados === n) return `${anio}-${dos(mes)}-${dos(d)}`;
  }
  return null;
}

/** Último día para anular: factura, 3 meses desde el sello; crédito fiscal y nota, el 10.º día hábil del mes siguiente. */
export function plazoAnulacion(tipoDte, fechaSello) {
  if (tipoDte === '01') return sumarMeses(fechaSello, 3);
  const [a, m] = partes(fechaSello);
  return m === 12 ? diaHabil(a + 1, 1, 10) : diaHabil(a, m + 1, 10);
}

/** Último día para una nota de crédito: 3 meses desde la fecha del crédito fiscal. */
export const plazoNotaCredito = (fecEmiCcf) => sumarMeses(fecEmiCcf, 3);

/** ¿Pasaron las 24 h para corregir y reenviar un rechazado? Entonces ya no se reenvía: se emite uno nuevo (emitir-nuevo). */
export const rechazoVencido = (rechazo, ahora = new Date()) => Boolean(rechazo?.corregirHasta) && new Date(rechazo.corregirHasta) <= ahora;

/** Solo una factura o un crédito fiscal se emiten de nuevo. Una nota de crédito no: su devolución, la comisión
 *  y el reembolso ya quedaron ligados a ella y se repetirían (la API responde 409; Katherine, 11 dic). */
export const seEmiteDeNuevo = (tipoDte) => tipoDte === '01' || tipoDte === '03';
export const NC_VENCIDA = 'Una nota de crédito vencida no se emite de nuevo: avise a quien da soporte al sistema.';

export function conteos(documentos) {
  const c = { todas: documentos.length, PENDIENTE: 0, PROCESADO: 0, RECHAZADO: 0, CONTINGENCIA: 0, INVALIDADO: 0 };
  for (const d of documentos) if (d.estado in c) c[d.estado]++;
  return c;
}

const plano = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

/** estado y tipo vacíos = todos; texto busca en nombre, número de control y código, sin tildes ni mayúsculas. */
export function filtrar(documentos, { estado, tipo, texto } = {}) {
  const t = plano(texto).trim();
  return documentos.filter((d) =>
    (!estado || d.estado === estado) && (!tipo || d.tipoDte === tipo)
    && (!t || [d.receptorNombre, d.numeroControl, d.codigoGeneracion].some((x) => plano(x).includes(t))));
}

/**
 * Totales de una nota de crédito: monto por línea = venta × cantidad ÷ cantidad vendida; IVA sobre el subtotal.
 * @param {{idDetalleVenta:number, cantidad:number, venta:number}[]} lineas del crédito fiscal
 * @param {Object<number,number>} seleccion idDetalleVenta → unidades a acreditar
 */
export function calcularNotaCredito(lineas, seleccion, ivaPct = 13) {
  const elegidas = lineas
    .map((l) => ({ ...l, cantidad: Number(seleccion[l.idDetalleVenta]) || 0, vendida: l.cantidad }))
    .filter((l) => l.cantidad > 0)
    .map(({ vendida, ...l }) => ({ ...l, monto: centavos(l.venta * l.cantidad / vendida) }));
  const subtotal = centavos(elegidas.reduce((s, l) => s + l.monto, 0));
  const iva = centavos(subtotal * ivaPct / 100);
  return { lineas: elegidas, subtotal, iva, total: centavos(subtotal + iva) };
}

const largo = (t) => String(t ?? '').trim().length;

/** Revisa el documento de quien pide la anulación; devuelve el texto del error o null. */
function errorDocumento(tipo, numero) {
  const n = String(numero).trim();
  if (tipo === '13' && !/^\d{8}-\d$/.test(n)) return 'El DUI se escribe así: 00000000-0';
  if (tipo === '13' && !duiValido(n)) return DUI_INVALIDO;
  const nit = n.replaceAll('-', '');
  if (tipo === '36' && !/^(\d{14}|\d{9})$/.test(nit)) return 'El NIT tiene 14 dígitos (o 9 si es el DUI).';
  if (tipo === '36' && nit.length === 9 && !duiValido(nit)) return DUI_INVALIDO;
  return null;
}

/**
 * Revisa la anulación antes de mandarla (tb_dtes_invalidaciones).
 * @returns {{campos: Object<string,string>}} clave → texto; vacío si todo está bien
 */
export function revisarAnulacion({ tipoAnulacion, motivo, solicitante = {}, idClienteReemplazo, clienteReemplazo, tipoDte, idClienteOriginal, reembolsos = [], pagos = [] }) {
  const campos = {};
  const tipo = Number(tipoAnulacion);
  if (tipo !== 1 && tipo !== 2) campos.tipoAnulacion = 'Elija el motivo de la anulación.';
  if (largo(motivo) < 5 || largo(motivo) > 200) campos.motivo = 'Escriba el motivo, de 5 a 200 letras.';
  if (!largo(solicitante.nombre)) campos['solicitante-nombre'] = 'Escriba quién pide la anulación.';
  else if (largo(solicitante.nombre) > 100) campos['solicitante-nombre'] = 'El nombre es muy largo (máximo 100).';
  if (!solicitante.tipoDocumento) campos['solicitante-tipo'] = 'Elija el tipo de documento.';
  if (!largo(solicitante.numDocumento)) campos['solicitante-numero'] = 'Escriba el número de documento.';
  else if (largo(solicitante.numDocumento) > 20) campos['solicitante-numero'] = 'El número es muy largo (máximo 20).';
  else if (solicitante.tipoDocumento && errorDocumento(solicitante.tipoDocumento, solicitante.numDocumento)) {
    campos['solicitante-numero'] = errorDocumento(solicitante.tipoDocumento, solicitante.numDocumento);
  }
  if (tipo === 1) {
    const nuevo = idClienteReemplazo ?? null;
    if (nuevo === null && tipoDte !== '01') campos.cliente = 'Elija la clienta correcta.';
    else if (nuevo === (idClienteOriginal ?? null)) campos.cliente = 'Elija una clienta distinta a la del documento.';
    else if (tipoDte === '03' && !clienteReemplazo?.nrc) campos.cliente = 'El crédito fiscal necesita una clienta con NRC.';
  }
  if (tipo === 2) {
    reembolsos.forEach((r, i) => {
      const forma = pagos.find((p) => p.idFormaPago === Number(r.idFormaPago));
      if (forma?.pideReferencia && !largo(r.referencia)) campos[`reembolso-${i}`] = 'Escriba la referencia del voucher o la transferencia.';
      else if (largo(r.referencia) > 40) campos[`reembolso-${i}`] = 'La referencia es muy larga (máximo 40).';
    });
  }
  return { campos };
}

/**
 * Revisa la nota de crédito antes de emitirla.
 * @param {{idDetalleVenta:number, cantidad:number, acreditada:number}[]} lineas del crédito fiscal
 * @param {Object<number,number|string>} seleccion idDetalleVenta → unidades
 * @param {{idFormaPago:number, referencia?:string}} reembolso
 * @returns {{campos: Object<string,string>}}
 */
export function revisarNotaCredito({ motivo, lineas = [], seleccion = {}, reembolso, pagos = [] }) {
  const campos = {};
  if (largo(motivo) < 5 || largo(motivo) > 3000) campos.motivo = 'Escriba el motivo, de 5 a 3000 letras.';
  let alguna = false;
  lineas.forEach((l, i) => {
    const cantidad = Number(seleccion[l.idDetalleVenta] || 0);
    const puede = l.cantidad - (l.acreditada ?? 0);
    if (!Number.isInteger(cantidad) || cantidad < 0 || cantidad > puede) campos[`linea-${i}`] = `Escriba de 0 a ${puede} unidades.`;
    else if (cantidad > 0) alguna = true;
  });
  if (!alguna && !Object.keys(campos).some((k) => k.startsWith('linea-'))) campos.lineas = 'Elija al menos una línea para acreditar.';
  const forma = pagos.find((p) => p.idFormaPago === Number(reembolso?.idFormaPago));
  if (!forma) campos.reembolso = 'Elija cómo se devuelve el dinero.';
  else if (forma.pideReferencia && !largo(reembolso.referencia)) campos.reembolso = 'Escriba la referencia del voucher o la transferencia.';
  return { campos };
}

const U = ['CERO', 'UN', 'DOS', 'TRES', 'CUATRO', 'CINCO', 'SEIS', 'SIETE', 'OCHO', 'NUEVE', 'DIEZ', 'ONCE', 'DOCE', 'TRECE', 'CATORCE', 'QUINCE',
  'DIECISÉIS', 'DIECISIETE', 'DIECIOCHO', 'DIECINUEVE', 'VEINTE', 'VEINTIÚN', 'VEINTIDÓS', 'VEINTITRÉS', 'VEINTICUATRO', 'VEINTICINCO',
  'VEINTISÉIS', 'VEINTISIETE', 'VEINTIOCHO', 'VEINTINUEVE'];
const DECENAS = ['', '', '', 'TREINTA', 'CUARENTA', 'CINCUENTA', 'SESENTA', 'SETENTA', 'OCHENTA', 'NOVENTA'];
const CENTENAS = ['', 'CIENTO', 'DOSCIENTOS', 'TRESCIENTOS', 'CUATROCIENTOS', 'QUINIENTOS', 'SEISCIENTOS', 'SETECIENTOS', 'OCHOCIENTOS', 'NOVECIENTOS'];

/** 1 a 999 en palabras. */
function menosDeMil(n) {
  if (n === 100) return 'CIEN';
  const r = n % 100;
  const resto = r === 0 ? '' : r < 30 ? U[r] : `${DECENAS[Math.floor(r / 10)]}${r % 10 ? ` Y ${U[r % 10]}` : ''}`;
  return [CENTENAS[Math.floor(n / 100)], resto].filter(Boolean).join(' ');
}

/** 91.5 → 'NOVENTA Y UN DÓLARES CON 50/100' (hasta 999,999.99; resumen.totalLetras). */
export function enLetras(monto) {
  const cents = Math.round(Number(monto) * 100);
  const entero = Math.floor(cents / 100);
  const miles = Math.floor(entero / 1000);
  const texto = [miles ? (miles === 1 ? 'MIL' : `${menosDeMil(miles)} MIL`) : '', entero % 1000 ? menosDeMil(entero % 1000) : '']
    .filter(Boolean).join(' ') || 'CERO';
  return `${texto} ${entero === 1 ? 'DÓLAR' : 'DÓLARES'} CON ${dos(cents % 100)}/100`;
}
