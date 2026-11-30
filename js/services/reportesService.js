/**
 * reportesService.js — Ligia Manzano Salón
 * Reporte de ventas.
 *
 *   GET /api/reportes/ventas?desde=2026-11-01&hasta=2026-11-30
 *         → { desde, hasta, ventas, servicios, productos, reembolsos, gananciaProductos, numeroVentas, ticketPromedio,
 *             comparacion, porDia, formasPago, porPersona, masVendidos }   (400 con campos.desde / campos.hasta)
 */
import { DATOS_PRUEBA } from '../config.js';
import { authFetch, ApiError } from '../utils/authFetch.js';
import { ErrorPrueba } from '../mocks/ventas.js';
import { reporteVentasPrueba } from '../mocks/reportes.js';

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

export async function obtenerReporteVentas(desde, hasta) {
  if (DATOS_PRUEBA.reportes) return prueba(() => reporteVentasPrueba(desde, hasta));
  return authFetch(`/reportes/ventas?desde=${desde}&hasta=${hasta}`);
}
