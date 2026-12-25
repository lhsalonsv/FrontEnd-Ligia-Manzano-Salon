/**
 * Promociones de prueba. Solo se usan con DATOS_PRUEBA.promociones = true (js/config.js).
 * Fechas relativas a hoy, para que siempre haya algo vigente. Los artículos son los de mocks/servicios.js y mocks/inventario.js.
 */
import { fechaIso } from '../utils/formato.js';
import { semanaDe } from '../utils/promociones.js';

const semana = semanaDe(fechaIso());
const p = (idPromocion, nombre, tipo, alcance, ids, extra) => ({ idPromocion, nombre, tipo, valor: null, lleva: null, paga: null, alcance, ids, activo: true, fechas: [], ...extra });

export const PROMOCIONES_PRUEBA = [
  p(1, 'Martes de tratamientos', 'PORCENTAJE', 'ESPECIALIDAD', [3], { valor: 20, fechas: [{ idFecha: 1, desde: fechaIso(new Date(), -40), hasta: null, dias: [2] }] }),
  p(2, 'Jueves de corte', 'PRECIO_ESPECIAL', 'SERVICIO', [2], { valor: 5, fechas: [{ idFecha: 2, desde: fechaIso(new Date(), -40), hasta: null, dias: [4] }] }),
  p(3, '2x1 en ampollas', 'LLEVA_PAGA', 'PRODUCTO', [7], { lleva: 2, paga: 1, fechas: [{ idFecha: 3, ...semana, dias: [] }] }),
  p(4, 'Temporada Aurora Pro', 'PORCENTAJE', 'MARCA', [1], { valor: 10, fechas: [{ idFecha: 4, desde: fechaIso(new Date(), -10), hasta: fechaIso(new Date(), 12), dias: [] }] }),
  p(5, 'Manicure gel con $3 menos', 'MONTO', 'SERVICIO', [13], { valor: 3 }),
];
