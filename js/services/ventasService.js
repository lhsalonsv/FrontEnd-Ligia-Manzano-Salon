/**
 * ventasService.js — Ligia Manzano Salón
 * Caja y cobro del punto de venta.
 *
 *   GET  /api/cajas/actual            → { caja: null | { idCaja, abiertaEn, fondoInicial, usuarioApertura, ventas, totalVentas, porFormaPago, efectivoEsperado,
 *                                               cierreAutomatico, cerradaEn }, porContar: [cajas que se cerraron solas y nadie ha contado] }
 *   POST /api/cajas                   { fondoInicial } → la caja (409 CAJA_ABIERTA)
 *   POST /api/cajas/{id}/cerrar       { efectivoContado } → { idCaja, efectivoEsperado, efectivoContado, diferencia, cerradaEn }
 *                                     (la caja abierta, o una de porContar para registrar su conteo)
 *   GET  /api/formas-pago             → [{ idFormaPago, nombre, codFormaPagoMh, pideReferencia }]
 *   GET  /api/cuentas-banco           → [{ codigoCuenta, nombre, numero }] (11 dic, falta en la API: sin ella el banco no se pide)
 *   POST /api/ventas                  { tipoDte, idCliente, detalle: [{ idServicio | idProducto, cantidad, precioUnitario, idEmpleado,
 *                                                 idPromocion, descuentoTipo, descuentoValor, motivoDescuento }],
 *                                       pagos: [{ idFormaPago, monto, referencia, montoRecibido, codigoCuentaBanco }] }
 *         → 201 { idVenta, tipoDte, subtotalSinIva, iva, descuento, total, cambio, dte }
 *         (400 con campos, 409 CAJA_CERRADA, 409 STOCK_INSUFICIENTE, 409 PROMOCION_NO_VIGENTE)
 */
import { DATOS_PRUEBA } from '../config.js';
import { authFetch, ApiError } from '../utils/authFetch.js';
import { obtenerSesion } from '../utils/session.js';
import { obtenerProducto } from './inventarioService.js';
import { obtenerCliente } from './clientesService.js';
import { obtenerServicio } from './serviciosService.js';
import { listarPromociones } from './promocionesService.js';
import { ErrorPrueba, FORMAS_PAGO_PRUEBA, CUENTAS_BANCO_PRUEBA, cajaActualPrueba, abrirCajaPrueba, cerrarCajaPrueba, cobrarPrueba } from '../mocks/ventas.js';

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

/**
 * Las cuentas bancarias donde caen los vouchers y las transferencias. Mientras la API no tenga el endpoint
 * (403/404/405) responde [] y el Punto de venta cobra como antes, sin pedir el banco: nunca deja de cargar por esto.
 */
export async function listarCuentasBanco() {
  if (DATOS_PRUEBA.ventas) return prueba(() => structuredClone(CUENTAS_BANCO_PRUEBA));
  try {
    return await authFetch('/cuentas-banco');
  } catch (error) {
    if ([403, 404, 405].includes(error.estado)) return [];
    throw error;
  }
}

/** Cobra la venta: la API calcula los totales, emite el DTE y descuenta el inventario. */
export async function cobrarVenta(venta) {
  if (!DATOS_PRUEBA.ventas) return authFetch('/ventas', { method: 'POST', cuerpo: venta });
  // En Vercel la venta sigue de prueba (falta POST /api/ventas), pero productos y clientes ya vienen de la API:
  // el stock y la clienta se revisan con esos datos, no con los de js/mocks/ (si no, todo producto real tiene 0).
  const real = { renglones: {} }; // renglones: código y descripción para el documento que queda en Facturación
  if (!DATOS_PRUEBA.inventario) {
    const fichas = await Promise.all(venta.detalle.filter((l) => l.idProducto).map((l) => obtenerProducto(l.idProducto)));
    real.existencias = Object.fromEntries(fichas.map((p) => [p.idProducto, { nombre: p.nombreProducto, cantidad: p.existencia }]));
    for (const p of fichas) real.renglones[`P${p.idProducto}`] = { codigo: p.codigo, descripcion: p.nombreProducto };
  }
  if (!DATOS_PRUEBA.servicios) {
    const fichas = await Promise.all(venta.detalle.filter((l) => l.idServicio).map((l) => obtenerServicio(l.idServicio)));
    for (const s of fichas) real.renglones[`S${s.idServicio}`] = { codigo: s.codigo ?? null, descripcion: s.nombreServicio };
  }
  if (!DATOS_PRUEBA.clientes && venta.idCliente) real.cliente = await obtenerCliente(venta.idCliente);
  const promociones = await listarPromociones();
  return prueba(() => cobrarPrueba(venta, real, promociones));
}
