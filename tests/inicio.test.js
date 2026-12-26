// npm test  (dashboard de inicio: por cobrar, estilistas, próximas citas y orden de «Requiere atención»)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { citasPorCobrar, citasSinEstilista, estadoEstilistas, citasDelDia, avisos } from '../js/utils/inicio.js';

const AHORA = new Date('2026-12-10T13:20:00-06:00');
const t = (h) => `2026-12-10T${h}:00-06:00`;
const cliente = { nombre: 'Carmen', apellido: 'Aguilar' };
const cita = (idCita, estado, ini, fin, idEmpleado = 1, extra = {}) => ({
  idCita, estado, idVenta: null, cliente, inicio: t(ini), fin: t(fin), ...extra,
  servicios: [{ nombreServicio: 'Keratina', idEmpleado, empleado: idEmpleado ? 'Karla Méndez' : null, inicio: t(ini), fin: t(fin) }],
});

const citas = [
  cita(1, 'EN_CURSO', '12:30', '14:00'),
  cita(2, 'AGENDADA', '11:00', '12:00', 2),              // terminó y nadie la cobró
  cita(3, 'ATENDIDA', '09:00', '10:00', 2, { idVenta: 5 }),
  cita(4, 'AGENDADA', '15:30', '16:30', null),            // sin estilista
  cita(5, 'AGENDADA', '14:00', '15:00', 2),
  cita(6, 'CANCELADA', '14:30', '15:30', 2),
  cita(7, 'NO_VINO', '16:00', '17:00', 2),
  cita(8, 'AGENDADA', '10:00', '10:30', 2, { idVenta: 9 }),
];

test('citasPorCobrar: terminadas, no cobradas, agendadas o en curso', () => {
  assert.deepEqual(citasPorCobrar(citas, AHORA).map((c) => c.idCita), [2]);
});

test('citasSinEstilista: solo las que aún no terminan', () => {
  assert.deepEqual(citasSinEstilista(citas, AHORA).map((c) => c.idCita), [4]);
});

test('estadoEstilistas: ocupada con quién y hasta cuándo, o libre con su próxima cita', () => {
  const [karla, daniela] = estadoEstilistas([{ idEmpleado: 1, nombre: 'Karla Méndez' }, { idEmpleado: 2, nombre: 'Daniela Cruz' }], citas, AHORA);
  assert.equal(karla.ocupada, true);
  assert.equal(karla.con, 'Carmen A.');
  assert.equal(karla.servicio, 'Keratina');
  assert.equal(karla.hasta, t('14:00'));
  assert.equal(daniela.ocupada, false);
  assert.equal(daniela.proxima, t('14:00')); // la cancelada de las 14:30 no cuenta
});

test('citasDelDia: primero lo que viene, luego lo que pasó; sin canceladas; máximo 6', () => {
  const { citas: lista, total } = citasDelDia(citas, AHORA);
  assert.equal(total, 7);
  assert.deepEqual(lista.map((c) => c.idCita), [1, 5, 4, 7, 2, 8]);
  assert.deepEqual(lista.map((c) => c.vista), ['en-curso', 'proxima', 'proxima', 'no-vino', 'sin-cobrar', 'atendida']);
  assert.equal(lista.find((c) => c.idCita === 4).sinEstilista, true);
  assert.equal(citasDelDia([], AHORA).total, 0);
});

test('avisos: orden de lo más grave a lo menos y textos con datos', () => {
  const datos = {
    dtes: {
      hacienda: { enLinea: false }, contingencia: { documentos: 3, inicio: t('13:00') },
      rechazados: [{ idDte: 9, numeroControl: 'DTE-01-M001P001-000000000000152', tipoDte: '01', descripcionMsg: 'DUI inválido', corregirHasta: '2026-12-11T10:00:00-06:00' }],
    },
    caja: { caja: { abiertaEn: '2026-12-09T08:00:00-06:00' } },
    agenda: { citas },
    productos: { conteos: { 'bajo-minimo': 3, agotados: 1 }, contenido: [{ nombreProducto: 'Esmalte gel rojo', existencia: 0 }] },
    mesAbierto: { anio: 2026, mes: 11 },
    partidasBorrador: 2,
    inventariosFisicos: [{ estado: 'BORRADOR', fechaCorte: '2026-12-01' }],
  };
  const l = avisos(datos, 'ADMINISTRADOR', AHORA);
  assert.deepEqual(l.map((a) => a.id), ['rechazo-9', 'hacienda', 'caja-anterior', 'por-cobrar', 'sin-estilista', 'stock', 'mes-contable', 'partidas', 'inventario-fisico']);
  assert.equal(l[0].titulo, 'Hacienda rechazó la factura DTE-01-…0152');
  assert.equal(l[0].accion, 'Corregir y reenviar');
  assert.equal(l[3].titulo, '1 cita terminada sin cobrar');
  assert.equal(l[5].titulo, '3 productos bajo el mínimo');
  assert.equal(l[5].detalle, 'Esmalte gel rojo agotado.');
  assert.equal(l[6].titulo, 'Falta cerrar noviembre de 2026');
  assert.deepEqual(l.filter((a) => a.grave).map((a) => a.id), ['rechazo-9', 'hacienda', 'caja-anterior']);
});

test('avisos: rechazo vencido pide emitir nuevo; sin datos o sin pendientes, lista vacía', () => {
  const vencido = { dtes: { rechazados: [{ idDte: 1, numeroControl: 'DTE-01-X-0000000000000001', tipoDte: '01', corregirHasta: '2026-12-10T08:00:00-06:00' }] } };
  assert.equal(avisos(vencido, 'RECEPCIONISTA', AHORA)[0].accion, 'Emitir nuevo');
  assert.equal(avisos(vencido, 'CONTADOR', AHORA)[0].accion, 'Emitir nuevo');
  assert.equal(avisos(vencido, 'AUDITOR', AHORA)[0].accion, 'Ver documento');
  // Una nota de crédito vencida no se emite de nuevo (la API responde 409)
  const ncVencida = { dtes: { rechazados: [{ ...vencido.dtes.rechazados[0], tipoDte: '05' }] } };
  assert.equal(avisos(ncVencida, 'ADMINISTRADOR', AHORA)[0].accion, 'Ver documento');
  assert.deepEqual(avisos({}, 'CONTADOR', AHORA), []);
  assert.deepEqual(avisos({ caja: { caja: { abiertaEn: '2026-12-10T08:00:00-06:00' } }, mesAbierto: { anio: 2026, mes: 12 } }, 'ADMINISTRADOR', AHORA), []);
});

test('avisos: uno por cada caja que se cerró sola y falta contar', () => {
  const caja = { caja: null, porContar: [
    { idCaja: 10, abiertaEn: '2026-12-08T08:00:00-06:00', efectivoEsperado: 50 }, { idCaja: 11, abiertaEn: '2026-12-09T08:00:00-06:00', efectivoEsperado: 418.2 }] };
  const l = avisos({ caja }, 'RECEPCIONISTA', AHORA);
  assert.deepEqual(l.map((a) => a.id), ['por-contar-10', 'por-contar-11']);
  assert.equal(l[1].titulo, 'La caja del 9 de diciembre se cerró sola');
  assert.equal(l[1].detalle, 'Quedan $418.20 en efectivo por contar.');
  assert.deepEqual(avisos({ caja: { caja: null } }, 'RECEPCIONISTA', AHORA), []); // API anterior, sin porContar
});
