/**
 * planillaService.js — Ligia Manzano Salón
 * Comisiones, planilla quincenal, aguinaldo y Quincena 25. Contrato en docs/contrato-api.md → "Comisiones y planilla".
 *
 *   GET  /api/planillas/quincena[?inicio=2026-12-01]                     → la quincena (sin inicio: la que toca cerrar, o la de hoy)
 *   GET  /api/planillas/quincena/{inicio}/empleados/{id}/comisiones      → sus movimientos
 *   PUT  /api/planillas/quincena/{inicio}/empleados/{id}                 → ajustes antes de cerrar
 *   POST /api/planillas/quincena/{inicio}/cerrar { totalLiquido } | /reabrir { motivo }
 *   GET  /api/prestaciones?tipo=AGUINALDO&anio=2026                      · POST /api/prestaciones { tipo, anio, fechaPago, total }
 */
import { DATOS_PRUEBA } from '../config.js';
import { authFetch } from '../utils/authFetch.js';
import { obtenerSesion } from '../utils/session.js';
import {
  estadoPlanillaPrueba, vistaQuincena, comisionesDeEmpleado, guardarAjuste as ajustarPrueba, cerrarQuincena, reabrirQuincena, vistaPrestacion, pagarPrestacion,
} from '../mocks/planilla.js';

export { validarAjuste } from '../mocks/planilla.js';

const BASE = '/planillas/quincena';
let estado = null; // se arma la primera vez que se usa
const prueba = async (accion) => {
  await new Promise((r) => setTimeout(r, 200));
  estado ??= estadoPlanillaPrueba();
  return accion(estado);
};

export const obtenerQuincena = (inicio = '') => (DATOS_PRUEBA.planilla
  ? prueba((p) => vistaQuincena(p, inicio || null)) : authFetch(`${BASE}${inicio ? `?inicio=${inicio}` : ''}`));

export const obtenerComisiones = (inicio, idEmpleado) => (DATOS_PRUEBA.planilla
  ? prueba((p) => comisionesDeEmpleado(p, inicio, idEmpleado)) : authFetch(`${BASE}/${inicio}/empleados/${idEmpleado}/comisiones`));

/** Los días, la vacación, otros descuentos y la renta escrita a mano. Todo vacío = vuelve a lo que calcula el sistema. Devuelve la quincena. */
export const guardarAjuste = (inicio, idEmpleado, datos) => (DATOS_PRUEBA.planilla
  ? prueba((p) => ajustarPrueba(p, inicio, idEmpleado, datos)) : authFetch(`${BASE}/${inicio}/empleados/${idEmpleado}`, { method: 'PUT', cuerpo: datos }));

/** `totalLiquido`: el que se ve en pantalla; si ya cambió, la API responde 409 PLANILLA_CAMBIO. */
export const cerrar = (inicio, totalLiquido) => (DATOS_PRUEBA.planilla
  ? prueba((p) => cerrarQuincena(p, inicio, { totalLiquido }, obtenerSesion()?.usuario.nombreCompleto)) : authFetch(`${BASE}/${inicio}/cerrar`, { method: 'POST', cuerpo: { totalLiquido } }));

export const reabrir = (inicio, motivo) => (DATOS_PRUEBA.planilla
  ? prueba((p) => reabrirQuincena(p, inicio, { motivo })) : authFetch(`${BASE}/${inicio}/reabrir`, { method: 'POST', cuerpo: { motivo } }));

export const obtenerPrestacion = (tipo, anio) => (DATOS_PRUEBA.planilla
  ? prueba((p) => vistaPrestacion(p, tipo, anio)) : authFetch(`/prestaciones?tipo=${tipo}&anio=${anio}`));

export const pagar = (datos) => (DATOS_PRUEBA.planilla ? prueba((p) => pagarPrestacion(p, datos)) : authFetch('/prestaciones', { method: 'POST', cuerpo: datos }));
