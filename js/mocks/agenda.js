/**
 * Agenda de prueba. Solo se usa con DATOS_PRUEBA.agenda = true (js/config.js).
 * El estado vive en sessionStorage 'lms.prueba-agenda'; sin sessionStorage (las pruebas de Node) queda en memoria.
 * Las citas iniciales son de hoy y de mañana (el domingo el salón está cerrado: ese día no hay citas).
 * Las respuestas tienen la forma de GET /api/agenda y GET /api/citas/{id}. Los errores son ErrorPrueba.
 */
import { CLIENTES_PRUEBA } from './clientes.js';
import { EMPLEADOS_PRUEBA, HORARIO_SALON_PRUEBA } from './empleados.js';
import { SERVICIOS_PRUEBA } from './servicios.js';
import { ErrorPrueba } from './ventas.js';
import { fechaIso } from '../utils/formato.js';
import { aHora, diaSemana, horaDe, instante, minutos, revisarCita } from '../utils/agenda.js';

const CLAVE = 'lms.prueba-agenda';

const cliente = (idCliente) => {
  const c = CLIENTES_PRUEBA.find((x) => x.idCliente === Number(idCliente));
  return c && { idCliente: c.idCliente, nombre: c.nombre, apellido: c.apellido, telefono: c.telefono, alergias: c.alergias };
};
const nombreEmpleada = (id) => {
  const e = EMPLEADOS_PRUEBA.find((x) => x.idEmpleado === Number(id));
  return e ? `${e.nombreEmpleado} ${e.apellido}` : null;
};

/** Arma una Cita completa. lineas = [{ idServicio, idEmpleado|null, inicio, fin }] (ISO). */
function armar(idCita, { idCliente, notas = null, estado = 'AGENDADA', idVenta = null, servicios }) {
  const lineas = servicios.map((l, i) => ({
    idCitaServicio: idCita * 10 + i + 1, idServicio: Number(l.idServicio),
    nombreServicio: SERVICIOS_PRUEBA.find((s) => s.idServicio === Number(l.idServicio)).nombreServicio,
    precio: SERVICIOS_PRUEBA.find((s) => s.idServicio === Number(l.idServicio)).precio,
    idEmpleado: l.idEmpleado == null ? null : Number(l.idEmpleado), empleado: l.idEmpleado == null ? null : nombreEmpleada(l.idEmpleado),
    inicio: l.inicio, fin: l.fin,
  }));
  return {
    idCita, estado, notas, idVenta, cliente: cliente(idCliente), servicios: lineas,
    inicio: lineas.reduce((m, l) => (l.inicio < m ? l.inicio : m), lineas[0].inicio),
    fin: lineas.reduce((m, l) => (l.fin > m ? l.fin : m), lineas[0].fin),
  };
}

/** [idServicio, idEmpleado, 'HH:MM'] → línea con la duración del servicio. */
const linea = (fecha) => ([idServicio, idEmpleado, hora]) => {
  const { duracionMin } = SERVICIOS_PRUEBA.find((s) => s.idServicio === idServicio);
  return { idServicio, idEmpleado, inicio: instante(fecha, hora), fin: instante(fecha, aHora(minutos(hora) + duracionMin)) };
};

function inicial() {
  const citas = [];
  const dia = (dias, definiciones) => {
    const fecha = fechaIso(new Date(), dias);
    if (diaSemana(fecha) === 7) return;
    for (const [extra, ...servicios] of definiciones) citas.push(armar(citas.length + 1, { ...extra, servicios: servicios.map(linea(fecha)) }));
  };
  dia(0, [
    [{ idCliente: 1, estado: 'ATENDIDA', idVenta: 900 }, [7, 1, '08:00']],
    [{ idCliente: 2, estado: 'EN_CURSO' }, [1, 3, '09:00']],
    [{ idCliente: 3, estado: 'NO_VINO' }, [12, 4, '10:00']],
    [{ idCliente: 4, estado: 'CANCELADA' }, [3, 1, '10:00']],
    [{ idCliente: 5, notas: 'Prefiere con quien esté libre.' }, [4, null, '11:00']],
    [{ idCliente: 3, notas: 'Primera vez con gel.' }, [13, 4, '11:00']],
    [{ idCliente: 1 }, [12, 4, '13:00'], [3, 3, '14:00']],
    [{ idCliente: 2 }, [11, 1, '15:00']],
  ]);
  dia(1, [
    [{ idCliente: 1 }, [10, 1, '09:00']],
    [{ idCliente: 4 }, [1, 2, '10:00']],
    [{ idCliente: 5 }, [14, 4, '12:00']],
  ]);
  return { citas, ultima: citas.length };
}

let enMemoria = null;

function leer() {
  try {
    const texto = sessionStorage.getItem(CLAVE);
    if (texto) return JSON.parse(texto);
  } catch { /* sin sessionStorage: se usa la memoria */ }
  return (enMemoria ??= inicial());
}

function guardar(estado) {
  enMemoria = estado;
  try { sessionStorage.setItem(CLAVE, JSON.stringify(estado)); } catch { /* queda en memoria */ }
}

const buscar = (estado, idCita) => {
  const cita = estado.citas.find((c) => c.idCita === Number(idCita));
  if (!cita) throw new ErrorPrueba(404, 'No encontramos esa cita.');
  return cita;
};

export function agendaPrueba(fecha) {
  const dia = diaSemana(fecha);
  const salon = HORARIO_SALON_PRUEBA.find((h) => h.diaSemana === dia);
  const estilistas = salon.abierto ? EMPLEADOS_PRUEBA.filter((e) => e.activo && e.horarios.some((h) => h.diaSemana === dia)).map((e) => ({
    idEmpleado: e.idEmpleado, nombre: `${e.nombreEmpleado} ${e.apellido}`, especialidades: [...e.especialidades],
    bloques: e.horarios.filter((h) => h.diaSemana === dia).map(({ horaInicio, horaFin }) => ({ horaInicio, horaFin })),
  })) : [];
  const citas = leer().citas.filter((c) => c.inicio.startsWith(fecha)).sort((a, b) => a.inicio.localeCompare(b.inicio));
  return structuredClone({ fecha, horario: { abierto: salon.abierto, horaAbre: salon.horaAbre, horaCierra: salon.horaCierra }, estilistas, citas });
}

export const citaPrueba = (idCita) => structuredClone(buscar(leer(), idCita));

/** Revisa el cuerpo con revisarCita. Sin las otras citas: 400 por datos; con ellas: 409 HORARIO_OCUPADO. */
function revisar(cuerpo, idCita = null) {
  const lineas = (cuerpo.servicios ?? []).map((s) => ({
    idServicio: s.idServicio, idEmpleado: s.idEmpleado ?? null, hora: s.inicio ? horaDe(s.inicio) : '',
    duracionMin: s.inicio && s.fin ? Math.round((Date.parse(s.fin) - Date.parse(s.inicio)) / 60000) : 0,
  }));
  const fecha = (cuerpo.servicios?.[0]?.inicio ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new ErrorPrueba(400, 'Revise los datos de la cita.', { campos: { servicios: 'Agregue al menos un servicio.' } });
  const { horario, estilistas, citas } = agendaPrueba(fecha);
  const datos = { cliente: cliente(cuerpo.idCliente), lineas, fecha, horario, estilistas, servicios: SERVICIOS_PRUEBA, idCita };
  const { campos } = revisarCita({ ...datos, citas: [] });
  if (Object.keys(campos).length) throw new ErrorPrueba(400, 'Revise los datos de la cita.', { campos });
  const choques = revisarCita({ ...datos, citas }).campos;
  if (Object.keys(choques).length) throw new ErrorPrueba(409, 'Esa estilista ya tiene una cita a esa hora.', { codigo: 'HORARIO_OCUPADO', campos: choques });
}

export function crearCitaPrueba(cuerpo) {
  revisar(cuerpo);
  const estado = leer();
  const cita = armar(++estado.ultima, cuerpo);
  estado.citas.push(cita);
  guardar(estado);
  return structuredClone(cita);
}

export function reprogramarPrueba(idCita, cuerpo) {
  const estado = leer();
  const actual = buscar(estado, idCita);
  if (actual.estado !== 'AGENDADA') throw new ErrorPrueba(409, 'Solo se puede reprogramar una cita agendada.', { codigo: 'ESTADO_INVALIDO' });
  revisar(cuerpo, actual.idCita);
  estado.citas[estado.citas.indexOf(actual)] = armar(actual.idCita, cuerpo);
  guardar(estado);
  return structuredClone(estado.citas.find((c) => c.idCita === actual.idCita));
}

const TRANSICIONES = { AGENDADA: ['EN_CURSO', 'NO_VINO', 'CANCELADA'], EN_CURSO: ['CANCELADA'] };

export function estadoCitaPrueba(idCita, estadoNuevo) {
  const estado = leer();
  const cita = buscar(estado, idCita);
  if (!TRANSICIONES[cita.estado]?.includes(estadoNuevo)) {
    throw new ErrorPrueba(409, `Una cita ${cita.estado.toLowerCase().replace('_', ' ')} no puede pasar a ${estadoNuevo.toLowerCase().replace('_', ' ')}.`, { codigo: 'ESTADO_INVALIDO' });
  }
  cita.estado = estadoNuevo;
  guardar(estado);
  return structuredClone(cita);
}

/** Cobro de la cita (POST /api/ventas con idCita): la deja ATENDIDA y le anota la venta. */
export function atenderCitaPrueba(idCita, idVenta) {
  const estado = leer();
  const cita = buscar(estado, idCita);
  if (cita.idVenta) throw new ErrorPrueba(409, 'Esa cita ya fue cobrada.', { codigo: 'CITA_COBRADA' });
  if (!['AGENDADA', 'EN_CURSO'].includes(cita.estado)) throw new ErrorPrueba(409, 'Esa cita no se puede cobrar.', { codigo: 'ESTADO_INVALIDO' });
  cita.estado = 'ATENDIDA';
  cita.idVenta = idVenta;
  guardar(estado);
  return structuredClone(cita);
}
