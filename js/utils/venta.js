/**
 * venta.js — Ligia Manzano Salón
 * Cálculos y revisiones del punto de venta (tb_ventas, tb_detalle_ventas, tb_pagos). Puro, sin DOM.
 * El backend hace lo mismo y es el que vale. Prueba: npm test
 */
import { centavos, sinIva } from './calculos.js';
import { dinero, fechaLarga } from './formato.js';

/** Aviso de una caja de `porContar` (GET /api/cajas/actual): se cerró sola y falta contar su efectivo. Inicio y Punto de venta. */
export const textoPorContar = (c) => ({
  titulo: `La caja del ${fechaLarga(c.abiertaEn)} se cerró sola`,
  detalle: `Quedan ${dinero(c.efectivoEsperado)} en efectivo por contar.`,
});

/** 'Se cierra sola a las 7:00 p. m.' o '… a la medianoche'; '' si la API no manda la hora. */
export function textoCierreAutomatico(valor) {
  if (!valor) return '';
  const f = new Date(valor);
  if (f.getHours() === 0 && f.getMinutes() === 0) return 'Se cierra sola a la medianoche';
  return `Se cierra sola a las ${f.toLocaleTimeString('es-SV', { hour: 'numeric', minute: '2-digit', hour12: true })}`;
}

/** Reparte un monto entre las líneas en proporción a su base; la última recibe el resto para que la suma sea exacta. */
function repartir(monto, bases) {
  const suma = bases.reduce((a, b) => a + b, 0);
  let usado = 0;
  return bases.map((b, i) => {
    const parte = i === bases.length - 1 ? centavos(monto - usado) : centavos(suma ? monto * b / suma : 0);
    usado = centavos(usado + parte);
    return parte;
  });
}

/** Importe de cada línea antes del descuento: con IVA en factura ('01'), sin IVA en crédito fiscal ('03'). */
function brutos(tipoDte, lineas, ivaPct) {
  return lineas.map((l) => centavos((tipoDte === '03' ? sinIva(l.precioUnitario, ivaPct) : l.precioUnitario) * l.cantidad));
}

const suma = (xs) => centavos(xs.reduce((a, b) => a + b, 0));

/**
 * Totales de una venta. Cada línea trae su descuento (promoción + el de a mano, de descuentosVenta en promociones.js).
 * `precioUnitario` y `descuento` son CON IVA; en crédito fiscal los dos se pasan a sin IVA, como salen en el documento.
 * @param {{tipoDte: '01'|'03', lineas: {precioUnitario:number, cantidad:number, descuento?:number}[], ivaPct?: number}} venta
 * @throws {Error} si el descuento de una línea pasa de lo que vale
 */
export function calcularVenta({ tipoDte, lineas, ivaPct = 13 }) {
  const bruto = brutos(tipoDte, lineas, ivaPct);
  const d = lineas.map((l, i) => {
    const conIva = centavos(l.descuento ?? 0);
    if (conIva > centavos(l.precioUnitario * l.cantidad)) throw new Error('El descuento no puede ser mayor que lo que vale la línea.');
    // El bruto sin IVA sale del precio redondeado × cantidad: un descuento casi total podría pasarlo por un centavo
    return tipoDte === '03' ? Math.min(sinIva(conIva, ivaPct), bruto[i]) : conIva;
  });
  let filas;
  if (tipoDte === '03') {
    const subs = bruto.map((b, i) => centavos(b - d[i]));
    const ivaTotal = centavos(suma(subs) * ivaPct / 100);
    const ivas = repartir(ivaTotal, subs);
    filas = bruto.map((b, i) => ({ bruto: b, descuento: d[i], subtotalSinIva: subs[i], iva: ivas[i], total: centavos(subs[i] + ivas[i]) }));
  } else {
    filas = bruto.map((b, i) => {
      const neto = centavos(b - d[i]);
      const sub = centavos(neto / (1 + ivaPct / 100));
      return { bruto: b, descuento: d[i], subtotalSinIva: sub, iva: centavos(neto - sub), total: neto };
    });
  }
  return {
    lineas: filas, subtotalSinIva: suma(filas.map((f) => f.subtotalSinIva)), iva: suma(filas.map((f) => f.iva)),
    descuento: suma(d), total: suma(filas.map((f) => f.total)),
  };
}

/**
 * Revisa los pagos contra el total (fn_pago_valido y fn_pagos_cuadran).
 * @returns {{errores: Object<number,string>, falta: number, cambio: number}} falta = lo que aún no se paga; cambio = vuelto del efectivo
 */
/**
 * @param {{codigoCuenta: string}[]} [bancos] cuentas bancarias de GET /api/cuentas-banco. Con la lista, cada pago con
 *   tarjeta o transferencia exige `codigoCuentaBanco` (el banco del voucher o el que recibe). Sin ella (la API todavía no la da), no se pide.
 */
export function revisarPagos(total, pagos, formas, bancos = []) {
  const errores = {};
  let cambio = 0;
  pagos.forEach((p, i) => {
    const forma = formas.find((f) => f.idFormaPago === Number(p.idFormaPago));
    const monto = Number(p.monto);
    if (!(monto > 0) || centavos(monto) !== monto) errores[i] = 'Escriba un monto mayor que cero, con dos decimales como máximo.';
    else if (forma?.pideReferencia && bancos.length && !bancos.some((b) => b.codigoCuenta === p.codigoCuentaBanco)) errores[i] = 'Elija el banco del voucher o de la transferencia.';
    else if (forma?.pideReferencia && !String(p.referencia ?? '').trim()) errores[i] = 'Escriba la referencia del voucher o la transferencia.';
    else if (p.montoRecibido != null && p.montoRecibido !== '') {
      if (forma?.codFormaPagoMh !== '01') errores[i] = 'Solo el efectivo lleva monto recibido.';
      else if (Number(p.montoRecibido) < monto) errores[i] = 'El efectivo recibido no puede ser menor que el monto.';
      else cambio = centavos(cambio + Number(p.montoRecibido) - monto);
    }
  });
  const pagado = suma(pagos.map((p) => Number(p.monto) || 0));
  const falta = centavos(total - pagado);
  if (falta < 0 && pagos.length) errores[pagos.length - 1] ??= `Los pagos pasan del total por $${(-falta).toFixed(2)}.`;
  return { errores, falta: Math.max(0, falta), cambio };
}

/** Datos del cliente que el crédito fiscal necesita (fe-ccf-v4, receptor), con su nombre en pantalla. */
const DATOS_CCF = [['razonSocial', 'razón social'], ['nit', 'NIT'], ['nrc', 'NRC'], ['codActividad', 'actividad económica'], ['idDistrito', 'distrito'], ['complemento', 'dirección']];

/**
 * Revisa la venta antes de cobrar.
 * @param {{tipoDte: string, cliente?: {razonSocial?: string, nit?: string, nrc?: string, codActividad?: string, idDistrito?: number, complemento?: string}|null, lineas: object[]}} venta
 * @returns {{campos: Object<string,string>}} clave → texto; vacío si todo está bien
 */
export function revisarVenta({ tipoDte, cliente, lineas }) {
  const campos = {};
  if (!lineas.length) campos.lineas = 'Agregue al menos un servicio o producto.';
  lineas.forEach((l, i) => {
    if (!l.idEmpleado) campos[`empleado-${i}`] = l.idProducto ? 'Elija quién lo vendió' : 'Elija quién lo realizó';
  });
  if (tipoDte === '03') {
    // El esquema del CCF (fe-ccf-v4) exige del receptor nombre, NIT, NRC, actividad y dirección con distrito
    const faltan = DATOS_CCF.filter(([k]) => !cliente?.[k]).map(([, nombre]) => nombre);
    if (!cliente) campos.cliente = 'El crédito fiscal necesita un cliente con NIT y NRC.';
    else if (faltan.length) campos.cliente = `Para emitir crédito fiscal le falta: ${faltan.join(', ')}. Complételo en su ficha de Clientes.`;
  }
  return { campos };
}
