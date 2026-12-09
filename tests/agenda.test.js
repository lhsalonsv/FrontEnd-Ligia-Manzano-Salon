// npm test  (reglas de la agenda y su mock)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  minutos, aHora, horaDe, instante, diaSemana, trabaja, estilistasPara, choque, encadenar, revisarCita, filaGrilla, filas,
} from '../js/utils/agenda.js';
import { agendaPrueba, crearCitaPrueba, estadoCitaPrueba, atenderCitaPrueba, citaPrueba } from '../js/mocks/agenda.js';

const karla = { idEmpleado: 1, especialidades: [1, 2], bloques: [{ horaInicio: '08:00', horaFin: '12:00' }, { horaInicio: '13:00', horaFin: '17:00' }] };
const marta = { idEmpleado: 4, especialidades: [4], bloques: [{ horaInicio: '10:00', horaFin: '16:00' }] };
const F = '2030-01-07'; // lunes
const servicios = [{ idServicio: 1, idEspecialidad: 1 }, { idServicio: 12, idEspecialidad: 4 }];
const horario = { abierto: true, horaAbre: '08:00', horaCierra: '18:00' };
const cita = (idCita, estado, idEmpleado, ini, fin) => ({ idCita, estado, servicios: [{ idEmpleado, inicio: instante(F, ini), fin: instante(F, fin) }] });

test('minutos y aHora', () => {
  assert.equal(minutos('08:30'), 510);
  assert.equal(aHora(510), '08:30');
  assert.equal(aHora(minutos('13:05')), '13:05');
});

test('horaDe lee UTC y -06:00 en hora de El Salvador', () => {
  assert.equal(horaDe('2026-11-30T15:00:00Z'), '09:00');
  assert.equal(horaDe('2026-11-30T09:00:00-06:00'), '09:00');
  assert.equal(horaDe('2026-12-01T03:30:00Z'), '21:30');
});

test('instante y diaSemana (1 = lunes, 7 = domingo)', () => {
  assert.equal(instante('2026-11-30', '09:00'), '2026-11-30T09:00:00-06:00');
  assert.equal(diaSemana('2026-11-30'), 1);
  assert.equal(diaSemana('2026-12-05'), 6);
  assert.equal(diaSemana('2026-12-06'), 7);
});

test('trabaja: el bloque partido por el almuerzo no se cruza', () => {
  assert.equal(trabaja(karla, '09:00', '10:00'), true);
  assert.equal(trabaja(karla, '08:00', '12:00'), true);
  assert.equal(trabaja(karla, '11:30', '12:30'), false);
  assert.equal(trabaja(karla, '12:00', '13:00'), false);
  assert.equal(trabaja(karla, '16:30', '17:30'), false);
});

test('estilistasPara: especialidad y tramo', () => {
  assert.deepEqual(estilistasPara(1, [karla, marta], '10:00', '11:00'), [karla]);
  assert.deepEqual(estilistasPara(4, [karla, marta], '10:00', '11:00'), [marta]);
  assert.deepEqual(estilistasPara(1, [karla, marta], '12:00', '13:00'), []);
});

test('choque: ignora canceladas y la misma cita; los bordes no chocan', () => {
  const citas = [cita(1, 'AGENDADA', 1, '09:00', '10:00'), cita(2, 'CANCELADA', 1, '11:00', '12:00')];
  const q = (id, ini, fin, ign) => choque(citas, id, instante(F, ini), instante(F, fin), ign);
  assert.equal(q(1, '09:30', '10:30')?.cita.idCita, 1);
  assert.equal(q(1, '10:00', '11:00'), null);
  assert.equal(q(1, '08:00', '09:00'), null);
  assert.equal(q(1, '11:00', '12:00'), null);
  assert.equal(q(4, '09:00', '10:00'), null);
  assert.equal(q(1, '09:00', '10:00', 1), null);
});

test('encadenar: la línea sin hora empieza al terminar la anterior', () => {
  const l = encadenar([{ hora: '09:00', duracionMin: 60 }, { hora: '', duracionMin: 45 }, { hora: '', duracionMin: 30 }]);
  assert.deepEqual(l.map((x) => x.hora), ['09:00', '10:00', '10:45']);
  assert.equal(encadenar([{ hora: '09:00', duracionMin: 30 }, { hora: '15:00', duracionMin: 30 }])[1].hora, '15:00');
});

test('revisarCita: cada regla', () => {
  const base = { cliente: { idCliente: 1 }, fecha: F, horario, estilistas: [karla, marta], citas: [cita(1, 'AGENDADA', 1, '09:00', '10:00')], servicios };
  const campos = (lineas, extra = {}) => revisarCita({ ...base, lineas, ...extra }).campos;
  const ok = { idServicio: 1, idEmpleado: 1, hora: '10:00', duracionMin: 60 };
  assert.deepEqual(campos([ok]), {});
  assert.ok(campos([ok], { cliente: null }).cliente);
  assert.ok(campos([]).servicios);
  assert.ok(campos([{ ...ok, idServicio: null }])['servicio-0']);
  assert.ok(campos([{ ...ok, hora: '07:00', idEmpleado: null }])['inicio-0']);
  assert.ok(campos([{ ...ok, hora: '17:30', idEmpleado: null }])['inicio-0']);
  assert.ok(campos([ok], { horario: { abierto: false } })['inicio-0']);
  assert.ok(campos([{ ...ok, duracionMin: 4 }])['duracion-0']);
  assert.ok(campos([{ ...ok, duracionMin: 601 }])['duracion-0']);
  assert.ok(campos([{ ...ok, idEmpleado: 4 }])['empleado-0']); // Marta no hace cabello
  assert.ok(campos([{ ...ok, hora: '12:00' }])['empleado-0']); // almuerzo
  assert.ok(campos([ok], { hoy: '2030-01-08' })['inicio-0']); // día que ya pasó
  assert.deepEqual(campos([ok], { hoy: F }), {}); // hoy sí
  assert.ok(campos([{ ...ok, hora: '09:30' }])['empleado-0']); // choca con la cita 1
  assert.deepEqual(campos([{ ...ok, hora: '09:30' }], { idCita: 1 }), {}); // reprogramando la misma
  assert.ok(campos([ok, { ...ok, hora: '10:30' }])['empleado-1']); // se cruzan dos líneas de la misma cita
  assert.deepEqual(campos([ok, { ...ok, hora: '11:00' }]), {});
});

test('filaGrilla y filas', () => {
  assert.equal(filaGrilla('08:00', '08:00'), 1);
  assert.equal(filaGrilla('09:30', '08:00'), 7);
  assert.equal(filas('09:00', '10:00'), 4);
  assert.equal(filas('09:00', '09:10'), 1);
});

test('mock: choque da 409 HORARIO_OCUPADO y cancelar libera el horario', () => {
  const cuerpo = (ini, fin) => ({ idCliente: 1, notas: null, servicios: [{ idServicio: 1, idEmpleado: 1, inicio: instante(F, ini), fin: instante(F, fin) }] });
  const primera = crearCitaPrueba(cuerpo('09:00', '10:00'));
  assert.equal(primera.estado, 'AGENDADA');
  assert.equal(primera.servicios[0].empleado, 'Karla Méndez');
  assert.ok(agendaPrueba(F).citas.some((c) => c.idCita === primera.idCita));
  assert.throws(() => crearCitaPrueba(cuerpo('09:30', '10:30')), (e) => e.estado === 409 && e.detalle.codigo === 'HORARIO_OCUPADO' && !!e.detalle.campos['empleado-0']);
  assert.throws(() => crearCitaPrueba({ idCliente: null, servicios: [] }), (e) => e.estado === 400);
  estadoCitaPrueba(primera.idCita, 'CANCELADA');
  assert.equal(crearCitaPrueba(cuerpo('09:30', '10:30')).estado, 'AGENDADA');
});

test('mock: atenderCitaPrueba dos veces da 409 y el domingo no hay estilistas', () => {
  const c = crearCitaPrueba({ idCliente: 2, servicios: [{ idServicio: 12, idEmpleado: 4, inicio: instante(F, '14:00'), fin: instante(F, '14:45') }] });
  atenderCitaPrueba(c.idCita, 77);
  assert.deepEqual([citaPrueba(c.idCita).estado, citaPrueba(c.idCita).idVenta], ['ATENDIDA', 77]);
  assert.throws(() => atenderCitaPrueba(c.idCita, 78), (e) => e.estado === 409 && e.detalle.codigo === 'CITA_COBRADA');
  assert.throws(() => estadoCitaPrueba(c.idCita, 'CANCELADA'), (e) => e.detalle.codigo === 'ESTADO_INVALIDO');
  const domingo = agendaPrueba('2030-01-06');
  assert.equal(domingo.horario.abierto, false);
  assert.deepEqual(domingo.estilistas, []);
});
