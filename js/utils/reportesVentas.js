/**
 * reportesVentas.js — Ligia Manzano Salón
 * Cálculos del reporte de ventas que la pantalla muestra y exporta (sin DOM). Prueba: npm test
 */
import { fechaIso } from './formato.js';
import { fechaDMY } from './hojas.js';

const uno = (n) => Math.round(n * 10) / 10;
const diasDelMes = (anio, mes) => new Date(anio, mes, 0).getDate(); // mes 1-12

/** Misma fecha un mes antes; si ese día no existe (31 → 30, 29 feb) cae en el último del mes. */
function mesAnterior(fecha) {
  const [a, m, d] = fecha.split('-').map(Number);
  const [anio, mes] = m === 1 ? [a - 1, 12] : [a, m - 1];
  return `${anio}-${String(mes).padStart(2, '0')}-${String(Math.min(d, diasDelMes(anio, mes))).padStart(2, '0')}`;
}

/** Tramo del mes anterior con los mismos días: 2026-03-01..03-31 → 2026-02-01..02-28. */
export const periodoComparacion = (desde, hasta) => ({ desde: mesAnterior(desde), hasta: mesAnterior(hasta) });

/** Cambio en % con 1 decimal (8.0 = subió 8 %); null si antes no había nada con qué comparar. */
export const variacion = (actual, anterior) => (anterior ? uno((actual - anterior) / anterior * 100) : null);

/** Agrega `pct` (0–100, relativo al día más alto) y `maximo: true` al primer día con el total más alto. */
export function alturas(porDia) {
  const max = Math.max(0, ...porDia.map((d) => d.total));
  const iMax = max > 0 ? porDia.findIndex((d) => d.total === max) : -1;
  return porDia.map((d, i) => ({ ...d, pct: max > 0 ? uno(d.total / max * 100) : 0, maximo: i === iMax }));
}

/** Agrega `pct` (1 decimal) de cada forma de pago sobre la suma. */
export function porcentajes(formasPago) {
  const suma = formasPago.reduce((a, f) => a + f.monto, 0);
  return formasPago.map((f) => ({ ...f, pct: suma > 0 ? uno(f.monto / suma * 100) : 0 }));
}

/** Mes 'YYYY-MM' completo; si es el mes en curso, hasta = hoy. */
export function rangoMes(anioMes, hoy = new Date()) {
  const [a, m] = anioMes.split('-').map(Number);
  const hoyIso = fechaIso(hoy);
  return { desde: `${anioMes}-01`, hasta: hoyIso.startsWith(anioMes) ? hoyIso : `${anioMes}-${String(diasDelMes(a, m)).padStart(2, '0')}` };
}

/** Filas de la hoja de Excel (para crearXlsx): bloques con su título y su cabecera, separados por una fila vacía. */
export function filasExcel(r) {
  const bloque = (titulo, cabecera, filas) => [{ tipo: 'seccion', v: [titulo] }, { tipo: 'cabecera', v: cabecera }, ...filas];
  return [
    ...bloque('Resumen', ['Concepto', 'Valor'], [
      ['Ventas', r.ventas], ['Servicios', r.servicios], ['Productos', r.productos], ['Reembolsos', r.reembolsos],
      ['Ganancia en productos', r.gananciaProductos], ['Número de ventas', r.numeroVentas], ['Ticket promedio', r.ticketPromedio],
      [`Mes anterior (${fechaDMY(r.comparacion.desde)} al ${fechaDMY(r.comparacion.hasta)})`, r.comparacion.ventas],
      ['Variación %', variacion(r.ventas, r.comparacion.ventas) ?? '']]), [],
    ...bloque('Ventas por día', ['Fecha', 'Total'], r.porDia.map((d) => [fechaDMY(d.fecha), d.total])), [],
    ...bloque('Formas de pago', ['Forma', 'Monto', '%'], porcentajes(r.formasPago).map((f) => [f.nombre, f.monto, f.pct])), [],
    ...bloque('Por persona', ['Persona', 'N.º de servicios', 'Monto servicios', 'N.º de productos', 'Monto productos'],
      r.porPersona.map((p) => [p.nombre, p.servicios, p.montoServicios, p.productos, p.montoProductos])), [],
    ...bloque('Servicios más vendidos', ['Servicio', 'Veces', 'Monto'], r.masVendidos.servicios.map((s) => [s.nombre, s.veces, s.monto])), [],
    ...bloque('Productos más vendidos', ['Producto', 'Unidades', 'Monto'], r.masVendidos.productos.map((p) => [p.nombre, p.veces, p.monto])),
  ];
}
