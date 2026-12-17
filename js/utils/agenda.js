/**
 * agenda.js — Ligia Manzano Salón
 * Reglas de la agenda (tb_citas, tb_cita_servicios): horas, choques de estilista y revisión del formulario de cita.
 * Funciones puras, sin DOM. Horas 'HH:MM' (24 h); instantes ISO con zona de El Salvador (-06:00). Prueba: npm test
 */

import { hora12 } from './horario.js';

const ZONA = 'America/El_Salvador';
const formatoHora = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });

/** '08:30' → 510 */
export const minutos = (hhmm) => {
  const [h, m] = String(hhmm).slice(0, 5).split(':').map(Number);
  return h * 60 + m;
};

/** 510 → '08:30' */
export const aHora = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;

/** Instante ISO → 'HH:MM' en El Salvador, venga en UTC ('Z') o con -06:00. */
export const horaDe = (iso) => formatoHora.format(new Date(iso));

/** ('2026-11-30', '09:00') → '2026-11-30T09:00:00-06:00' */
export const instante = (fecha, hhmm) => `${fecha}T${hhmm}:00-06:00`;

/** 'YYYY-MM-DD' → 1..7 (1 = lunes, como tb_horarios). */
export const diaSemana = (fecha) => new Date(`${fecha}T00:00:00Z`).getUTCDay() || 7;

/** ¿Algún bloque de la estilista cubre todo [inicio, fin]? */
export const trabaja = (estilista, inicio, fin) =>
  estilista.bloques.some((b) => b.horaInicio.slice(0, 5) <= inicio && fin <= b.horaFin.slice(0, 5));

/** Las estilistas con esa especialidad que trabajan todo ese tramo. */
export const estilistasPara = (idEspecialidad, estilistas, inicio, fin) =>
  estilistas.filter((e) => e.especialidades.includes(idEspecialidad) && trabaja(e, inicio, fin));

const seCruzan = (aIni, aFin, bIni, bFin) => aIni < bFin && bIni < aFin;

/** Primer servicio de otra cita (no CANCELADA) con esa estilista que se cruza con [inicioIso, finIso). Los bordes que se tocan no chocan. */
export function choque(citas, idEmpleado, inicioIso, finIso, idCitaIgnorar = null) {
  const ini = Date.parse(inicioIso);
  const fin = Date.parse(finIso);
  for (const cita of citas) {
    if (cita.estado === 'CANCELADA' || cita.idCita === idCitaIgnorar) continue;
    const servicio = cita.servicios.find((s) => s.idEmpleado === idEmpleado && seCruzan(ini, fin, Date.parse(s.inicio), Date.parse(s.fin)));
    if (servicio) return { cita, servicio };
  }
  return null;
}

/** Cada línea sin `hora` empieza cuando termina la anterior. Modifica y devuelve la misma lista. */
export function encadenar(lineas) {
  lineas.forEach((l, i) => {
    const previa = lineas[i - 1];
    if (!l.hora && previa?.hora) l.hora = aHora(minutos(previa.hora) + (Number(previa.duracionMin) || 0));
  });
  return lineas;
}

/**
 * Revisa el formulario de cita. Claves: cliente, servicios, servicio-<i>, empleado-<i>, inicio-<i>, duracion-<i>.
 * @param {{ idServicio, idEmpleado, hora, duracionMin }[]} lineas
 * @param {{ idCita?: number }} datos idCita = la que se reprograma (no choca consigo misma)
 * @returns {{ campos: Record<string, string> }}
 */
export function revisarCita({ cliente, lineas, fecha, horario, estilistas, citas, servicios, idCita = null, hoy = null }) {
  const campos = {};
  if (!cliente) campos.cliente = 'Elija a la clienta.';
  if (!lineas.length) campos.servicios = 'Agregue al menos un servicio.';
  if (hoy && fecha < hoy) { // la API responde 400 inicio-N (8 dic)
    lineas.forEach((l, i) => { campos[`inicio-${i}`] = 'Ese día ya pasó: elija hoy o un día que venga.'; });
    return { campos };
  }
  lineas.forEach((l, i) => {
    const servicio = servicios.find((s) => s.idServicio === Number(l.idServicio));
    if (!servicio) campos[`servicio-${i}`] = 'Elija el servicio.';
    const dur = Number(l.duracionMin);
    if (!Number.isInteger(dur) || dur < 5 || dur > 600) { campos[`duracion-${i}`] = 'La duración va de 5 a 600 minutos.'; return; }
    if (!l.hora) { campos[`inicio-${i}`] = 'Escriba la hora de inicio.'; return; }
    const inicio = l.hora.slice(0, 5);
    const fin = aHora(minutos(inicio) + dur);
    if (!horario.abierto) campos[`inicio-${i}`] = 'El salón está cerrado ese día.';
    else if (inicio < horario.horaAbre.slice(0, 5) || fin > horario.horaCierra.slice(0, 5)) {
      campos[`inicio-${i}`] = `El salón atiende de ${hora12(horario.horaAbre)} a ${hora12(horario.horaCierra)}`;
    }
    if (l.idEmpleado == null || l.idEmpleado === '') return;
    const idEmpleado = Number(l.idEmpleado);
    const estilista = estilistas.find((e) => e.idEmpleado === idEmpleado);
    if (!estilista) campos[`empleado-${i}`] = 'Esa estilista no trabaja ese día.';
    else if (servicio && !estilista.especialidades.includes(servicio.idEspecialidad)) campos[`empleado-${i}`] = 'Esa estilista no hace este servicio.';
    else if (!trabaja(estilista, inicio, fin)) campos[`empleado-${i}`] = 'Esa estilista no trabaja a esa hora.';
    else if (choque(citas, idEmpleado, instante(fecha, inicio), instante(fecha, fin), idCita)
      || lineas.some((o, j) => j !== i && Number(o.idEmpleado) === idEmpleado && o.hora && Number(o.duracionMin) > 0
        && seCruzan(minutos(inicio), minutos(fin), minutos(o.hora), minutos(o.hora) + Number(o.duracionMin)))) {
      campos[`empleado-${i}`] = 'Esa estilista ya tiene una cita a esa hora.';
    }
  });
  return { campos };
}

/** Fila de la grilla (base 1) donde empieza `hora`, con filas de `paso` minutos desde `horaAbre`. */
export const filaGrilla = (hora, horaAbre, paso = 15) => Math.floor((minutos(hora) - minutos(horaAbre)) / paso) + 1;

/** Cuántas filas ocupa el tramo [inicio, fin] (mínimo 1). */
export const filas = (inicio, fin, paso = 15) => Math.max(1, Math.ceil((minutos(fin) - minutos(inicio)) / paso));
