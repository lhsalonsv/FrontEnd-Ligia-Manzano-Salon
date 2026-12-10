/**
 * facturacionService.js — Ligia Manzano Salón
 * Documentos tributarios (facturas, créditos fiscales y notas de crédito).
 *
 *   GET   /api/dtes?fecha=AAAA-MM-DD | ?desde=&hasta= | ?buscar=texto → { fecha, desde, hasta, documentos, hacienda, contingencia, rechazados }
 *   GET   /api/dtes/{id}                              → Detalle
 *   POST  /api/dtes/{id}/invalidar     { tipoAnulacion, motivo, solicitante, idClienteReemplazo, reembolsos } → Detalle (RECEPCIONISTA)
 *   POST  /api/dtes/{id}/nota-credito  { motivo, lineas: [{ idDetalleVenta, cantidad }], reembolso } → 201 Detalle de la nota (ADMINISTRADOR)
 *   POST  /api/dtes/{id}/correo        { correo | null } → { correoEnviadoEn, correo }
 *   POST  /api/dtes/{id}/reenviar      { receptor | null } → Detalle (solo RECHAZADO, dentro de las 24 h)
 *   POST  /api/dtes/{id}/emitir-nuevo  { receptor | null } → 201 Detalle del nuevo (RECHAZADO vencido: otro código y número)
 *   POST  /api/contingencia/reintentar → { hacienda, contingencia }
 *         (400 con campos; 409 FUERA_DE_PLAZO, DENTRO_DE_PLAZO, YA_EMITIDO, TIENE_NC, ESTADO_INVALIDO, CAJA_CERRADA, RECHAZADO_MH; 503 HACIENDA_SIN_RESPUESTA)
 */
import { DATOS_PRUEBA } from '../config.js';
import { authFetch, ApiError } from '../utils/authFetch.js';
import { obtenerSesion } from '../utils/session.js';
import { ErrorPrueba } from '../mocks/ventas.js';
import { paramsRango, exigirRango } from '../utils/rangoFechas.js';
import {
  listarDtesPrueba, detalleDtePrueba, invalidarPrueba, notaCreditoPrueba, correoPrueba, reenviarPrueba, emitirNuevoPrueba, reintentarPrueba,
} from '../mocks/facturacion.js';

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

const usuario = () => obtenerSesion()?.usuario ?? null;

/** `{ desde, hasta }` (un día: iguales); con `buscar` (3 letras o más) busca en todos los días. */
export async function listarDtes({ desde, hasta, buscar } = {}) {
  if (DATOS_PRUEBA.facturacion) return prueba(() => listarDtesPrueba({ desde, hasta, buscar }));
  if (buscar) return authFetch(`/dtes?${new URLSearchParams({ buscar })}`);
  const r = { desde, hasta };
  return exigirRango(await authFetch(`/dtes?${new URLSearchParams(paramsRango(r))}`), r);
}

export async function obtenerDte(idDte) {
  if (DATOS_PRUEBA.facturacion) return prueba(() => detalleDtePrueba(idDte, usuario()));
  return authFetch(`/dtes/${idDte}`);
}

export async function invalidarDte(idDte, cuerpo) {
  if (DATOS_PRUEBA.facturacion) return prueba(() => invalidarPrueba(idDte, cuerpo, usuario()));
  return authFetch(`/dtes/${idDte}/invalidar`, { method: 'POST', cuerpo });
}

export async function emitirNotaCredito(idDte, cuerpo) {
  if (DATOS_PRUEBA.facturacion) return prueba(() => notaCreditoPrueba(idDte, cuerpo, usuario()));
  return authFetch(`/dtes/${idDte}/nota-credito`, { method: 'POST', cuerpo });
}

/** correo null = el del receptor. */
export async function enviarCorreoDte(idDte, correo = null) {
  if (DATOS_PRUEBA.facturacion) return prueba(() => correoPrueba(idDte, correo));
  return authFetch(`/dtes/${idDte}/correo`, { method: 'POST', cuerpo: { correo } });
}

/** receptor: null (se reenvía igual) o { nombre, tipoDocumento, numDocumento, correo }. */
export async function reenviarDte(idDte, receptor = null) {
  if (DATOS_PRUEBA.facturacion) return prueba(() => reenviarPrueba(idDte, receptor, usuario()));
  return authFetch(`/dtes/${idDte}/reenviar`, { method: 'POST', cuerpo: { receptor } });
}

/** Rechazado vencido: documento nuevo para la misma venta (mismo cuerpo que reenviar). */
export async function emitirNuevoDte(idDte, receptor = null) {
  if (DATOS_PRUEBA.facturacion) return prueba(() => emitirNuevoPrueba(idDte, receptor, usuario()));
  return authFetch(`/dtes/${idDte}/emitir-nuevo`, { method: 'POST', cuerpo: { receptor } });
}

export async function reintentarContingencia() {
  if (DATOS_PRUEBA.facturacion) return prueba(() => reintentarPrueba());
  return authFetch('/contingencia/reintentar', { method: 'POST' });
}
