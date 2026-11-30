/**
 * ventasService.js — Ligia Manzano Salón
 * Caja y cobro del punto de venta.
 *
 *   GET  /api/cajas/actual            → { caja: null | { idCaja, abiertaEn, fondoInicial, usuarioApertura, ventas, totalVentas, porFormaPago, efectivoEsperado } }
 *   POST /api/cajas                   { fondoInicial } → la caja (409 CAJA_ABIERTA)
 *   POST /api/cajas/{id}/cerrar       { efectivoContado } → { idCaja, efectivoEsperado, efectivoContado, diferencia, cerradaEn }
 *   GET  /api/formas-pago             → [{ idFormaPago, nombre, codFormaPagoMh, pideReferencia }]
 *   POST /api/ventas                  { tipoDte, idCliente, descuento, motivoDescuento, detalle: [{ idServicio | idProducto, cantidad, precioUnitario, idEmpleado }],
 *                                       pagos: [{ idFormaPago, monto, referencia, montoRecibido }] }
 *         → 201 { idVenta, tipoDte, subtotalSinIva, iva, descuento, total, cambio, dte }
 *         (400 con campos, 409 CAJA_CERRADA, 409 STOCK_INSUFICIENTE)
 */
import { DATOS_PRUEBA } from '../config.js';
import { authFetch, ApiError } from '../utils/authFetch.js';
import { obtenerSesion } from '../utils/session.js';
import { ErrorPrueba, FORMAS_PAGO_PRUEBA, cajaActualPrueba, abrirCajaPrueba, cerrarCajaPrueba, cobrarPrueba } from '../mocks/ventas.js';

const esperar = () => new Promise((r) => setTimeout(r, 250));

/** Corre la función de prueba y convierte sus errores en ApiError, como haría authFetch. */
async function prueba(fn) {
  await esperar();
  try {
    return fn();
  } catch (e) {
    if (e instanceof ErrorPrueba) throw new ApiError(e.estado, e.message, e.detalle);
    throw e;
  }
}

export async function obtenerCajaActual() {
  if (DATOS_PRUEBA.ventas) return prueba(cajaActualPrueba);
  return authFetch('/cajas/actual');
}

export async function abrirCaja({ fondoInicial }) {
  if (DATOS_PRUEBA.ventas) return prueba(() => abrirCajaPrueba({ fondoInicial }, obtenerSesion()?.usuario.nombreCompleto ?? ''));
  return authFetch('/cajas', { method: 'POST', cuerpo: { fondoInicial } });
}

export async function cerrarCaja(idCaja, { efectivoContado }) {
  if (DATOS_PRUEBA.ventas) return prueba(() => cerrarCajaPrueba(idCaja, { efectivoContado }));
  return authFetch(`/cajas/${idCaja}/cerrar`, { method: 'POST', cuerpo: { efectivoContado } });
}

export async function listarFormasPago() {
  if (DATOS_PRUEBA.ventas) return prueba(() => structuredClone(FORMAS_PAGO_PRUEBA));
  return authFetch('/formas-pago');
}

/** Cobra la venta: la API calcula los totales, emite el DTE y descuenta el inventario. */
export async function cobrarVenta(venta) {
  if (DATOS_PRUEBA.ventas) return prueba(() => cobrarPrueba(venta));
  return authFetch('/ventas', { method: 'POST', cuerpo: venta });
}
