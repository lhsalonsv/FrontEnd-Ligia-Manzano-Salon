/**
 * agendaService.js — Ligia Manzano Salón
 * Agenda del día y citas.
 *
 *   GET   /api/agenda?fecha=AAAA-MM-DD → { fecha, horario, estilistas, citas }
 *   GET   /api/citas/{id}              → Cita
 *   POST  /api/citas                   { idCliente, notas, servicios: [{ idServicio, idEmpleado, inicio, fin }] } → 201 Cita
 *   PUT   /api/citas/{id}              mismo cuerpo → Cita (solo AGENDADA)
 *   PATCH /api/citas/{id}/estado       { estado: 'EN_CURSO' | 'NO_VINO' | 'CANCELADA' } → Cita
 *         (400 con campos, 409 HORARIO_OCUPADO con campos, 409 ESTADO_INVALIDO)
 */
import { DATOS_PRUEBA } from '../config.js';
import { authFetch, ApiError } from '../utils/authFetch.js';
import { ErrorPrueba } from '../mocks/ventas.js';
import { agendaPrueba, citaPrueba, crearCitaPrueba, reprogramarPrueba, estadoCitaPrueba } from '../mocks/agenda.js';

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

export async function obtenerAgenda(fecha) {
  if (DATOS_PRUEBA.agenda) return prueba(() => agendaPrueba(fecha));
  return authFetch(`/agenda?fecha=${encodeURIComponent(fecha)}`);
}

export async function obtenerCita(idCita) {
  if (DATOS_PRUEBA.agenda) return prueba(() => citaPrueba(idCita));
  return authFetch(`/citas/${idCita}`);
}

export async function crearCita(cuerpo) {
  if (DATOS_PRUEBA.agenda) return prueba(() => crearCitaPrueba(cuerpo));
  return authFetch('/citas', { method: 'POST', cuerpo });
}

export async function reprogramarCita(idCita, cuerpo) {
  if (DATOS_PRUEBA.agenda) return prueba(() => reprogramarPrueba(idCita, cuerpo));
  return authFetch(`/citas/${idCita}`, { method: 'PUT', cuerpo });
}

export async function cambiarEstadoCita(idCita, estado) {
  if (DATOS_PRUEBA.agenda) return prueba(() => estadoCitaPrueba(idCita, estado));
  return authFetch(`/citas/${idCita}/estado`, { method: 'PATCH', cuerpo: { estado } });
}
