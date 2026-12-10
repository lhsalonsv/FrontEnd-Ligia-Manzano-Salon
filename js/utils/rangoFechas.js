/**
 * rangoFechas.js — Ligia Manzano Salón
 * Ver varios días seguidos (Facturación y Bitácora): desde–hasta, flechas que mueven el rango entero, "Hoy".
 * Las fechas son 'AAAA-MM-DD' (hora de El Salvador).
 */
import { fechaIso, MESES } from './formato.js';

export const FECHA = /^\d{4}-\d{2}-\d{2}$/;
export const SIN_RANGO = 'La API todavía no acepta varios días: elija un solo día.';

/** Cuántos días abarca, contando los dos extremos. */
export const diasDe = ({ desde, hasta }) => Math.round((Date.parse(hasta) - Date.parse(desde)) / 864e5) + 1;

export const esHoy = ({ desde, hasta }) => desde === hasta && hasta === fechaIso();

/** Las flechas mueven el rango entero: un día si es un día, una semana si es una semana. */
export function moverRango(r, sentido) {
  const n = diasDe(r) * sentido;
  return { desde: fechaIso(r.desde, n), hasta: fechaIso(r.hasta, n) };
}

/**
 * Corrige lo que se eligió en los dos campos. `cambio` = 'desde' | 'hasta' (el campo que tocó la persona): si quedó
 * al revés o pasa de `maximo` días, se mueve el otro extremo. `tope` (opcional) = la última fecha permitida.
 */
export function ajustarRango({ desde, hasta }, cambio, { maximo, tope } = {}) {
  if (tope && hasta > tope) hasta = tope;
  if (tope && desde > tope) desde = tope;
  if (desde > hasta) { if (cambio === 'hasta') desde = hasta; else hasta = desde; }
  if (maximo && diasDe({ desde, hasta }) > maximo) {
    if (cambio === 'hasta') desde = fechaIso(hasta, 1 - maximo); else hasta = fechaIso(desde, maximo - 1);
  }
  return { desde, hasta };
}

/** ?desde=&hasta= o el ?fecha= de antes; sin nada válido, hoy. */
export function rangoDeUrl(params, opciones) {
  const leer = (k) => (FECHA.test(params.get(k) ?? '') ? params.get(k) : '');
  const desde = leer('desde') || leer('fecha') || fechaIso();
  return ajustarRango({ desde, hasta: leer('hasta') || desde }, 'desde', opciones);
}

/** Un día → { fecha } (lo que la API ya aceptaba); varios → { desde, hasta }. */
export const paramsRango = ({ desde, hasta }) => (desde === hasta ? { fecha: desde } : { desde, hasta });

/** La API de antes solo conoce ?fecha: si no devuelve el mismo rango, ignoró desde/hasta y no hay que mostrar lo que trajo. */
export function exigirRango(datos, r) {
  if (r.desde !== r.hasta && (datos?.desde !== r.desde || datos?.hasta !== r.hasta)) throw new Error(SIN_RANGO);
  return datos;
}

/** 'Del 1 al 7 de septiembre' · 'Del 28 de noviembre al 4 de diciembre' · con el año si no es este o si cambia. */
export function textoRango({ desde, hasta }) {
  const [a1, m1, d1] = desde.split('-').map(Number);
  const [a2, m2, d2] = hasta.split('-').map(Number);
  const otroAnio = a1 !== a2 || a2 !== new Date().getFullYear();
  const fin = `${d2} de ${MESES[m2 - 1]}${otroAnio ? ` de ${a2}` : ''}`;
  if (a1 !== a2) return `Del ${d1} de ${MESES[m1 - 1]} de ${a1} al ${fin}`;
  return m1 === m2 ? `Del ${d1} al ${fin}` : `Del ${d1} de ${MESES[m1 - 1]} al ${fin}`;
}
