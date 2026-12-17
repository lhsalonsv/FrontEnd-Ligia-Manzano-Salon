/**
 * planilla.js — Ligia Manzano Salón
 * Cálculo de la planilla quincenal, el aguinaldo y la Quincena 25 (sin DOM). El backend hace los mismos y es el que vale:
 * aquí sirven a los datos de prueba y de referencia. Reglas y casos: docs/contrato-api.md → "Comisiones y planilla".
 * Prueba: npm test
 */
import { centavos } from './calculos.js';

const DIA = 864e5;
const utc = (iso) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const sumarDias = (fecha, n) => iso(utc(fecha) + n * DIA);
const diasEntre = (desde, hasta) => Math.round((utc(hasta) - utc(desde)) / DIA);
const sumar = (filas, clave) => centavos(filas.reduce((s, f) => s + (f[clave] ?? 0), 0));

// --- Quincenas -----------------------------------------------------------------

/** La quincena de una fecha: del 1 al 15, o del 16 al último día del mes. */
export function quincenaDe(fecha) {
  const mes = fecha.slice(0, 7);
  if (Number(fecha.slice(8, 10)) <= 15) return { inicio: `${mes}-01`, fin: `${mes}-15` };
  return { inicio: `${mes}-16`, fin: iso(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)) };
}
export const quincenaSiguiente = ({ fin }) => quincenaDe(sumarDias(fin, 1));
export const quincenaAnterior = ({ inicio }) => quincenaDe(sumarDias(inicio, -1));

/**
 * Días pagados (0 a 15). Mes comercial de 30: toda quincena completa vale 15, también la del 16 al 31 y la del 16 al 28 de febrero.
 * Si entró o salió a media quincena se restan los días de antes del ingreso o de después de la baja (el 31 no cuenta).
 */
export function diasTrabajados({ fechaIngreso, fechaBaja = null }, { inicio, fin }) {
  if (fechaIngreso > fin || (fechaBaja && fechaBaja < inicio)) return 0;
  const primero = Number(inicio.slice(8, 10));
  const posicion = (fecha) => Math.min(Number(fecha.slice(8, 10)) - primero + 1, 15); // 1 a 15 dentro de la quincena
  const antes = fechaIngreso > inicio ? posicion(fechaIngreso) - 1 : 0;
  const despues = fechaBaja && fechaBaja < fin ? 15 - posicion(fechaBaja) : 0;
  return Math.max(0, 15 - antes - despues);
}

// --- Descuentos ------------------------------------------------------------------

/** Retención quincenal de renta (Decreto 10/2025): [hasta, cuota fija, % sobre el exceso, exceso de]. */
const TRAMOS_RENTA = [[275, 0, 0, 0], [447.62, 8.83, 10, 275], [1019.05, 30, 20, 447.62], [Infinity, 144.28, 30, 1019.05]];

/** Renta de la quincena. `gravado` = devengado − ISSS − AFP. */
export function rentaQuincenal(gravado) {
  const [, cuota, pct, exceso] = TRAMOS_RENTA.find(([hasta]) => gravado <= hasta);
  return centavos(cuota + Math.max(0, gravado - exceso) * pct / 100);
}

/** Recargo por vacación: 30 % del salario de la quincena completa (art. 177 del Código de Trabajo). */
export const recargoVacacion = (sueldoBaseMensual) => centavos(sueldoBaseMensual / 2 * 0.3);

/**
 * Una línea de la planilla.
 * @param {{sueldoBaseMensual, fechaIngreso, fechaBaja, afpAdministradora, numeroIsss}} empleado
 * @param {{comisiones?: number, ajuste?: object|null, quincena: {inicio, fin}, reglas: {isssEmpleadoPct, isssTopeMensual, afpEmpleadoPct}}} o
 *        ajuste: lo que escribió la contadora: { diasTrabajados, conVacacion, otrosDescuentos, renta, motivo } (null = lo calcula el sistema).
 */
export function lineaPlanilla(empleado, { comisiones = 0, ajuste = null, quincena, reglas }) {
  const diasSistema = diasTrabajados(empleado, quincena);
  const dias = ajuste?.diasTrabajados ?? diasSistema;
  const salario = centavos(empleado.sueldoBaseMensual / 30 * dias);
  const vacacion = ajuste?.conVacacion ? recargoVacacion(empleado.sueldoBaseMensual) : 0;
  const devengado = centavos(salario + vacacion + comisiones);
  const cotiza = Math.max(0, devengado);
  const isss = empleado.numeroIsss ? centavos(Math.min(cotiza, reglas.isssTopeMensual / 2) * reglas.isssEmpleadoPct / 100) : 0;
  const afp = empleado.afpAdministradora ? centavos(cotiza * reglas.afpEmpleadoPct / 100) : 0;
  const rentaSistema = rentaQuincenal(centavos(cotiza - isss - afp));
  const renta = ajuste?.renta ?? rentaSistema;
  const otrosDescuentos = ajuste?.otrosDescuentos ?? 0;
  return {
    diasSistema, diasTrabajados: dias, salario, vacacion, comisiones, devengado, isss, afp, afpAdministradora: empleado.afpAdministradora ?? null,
    renta, rentaSistema, rentaManual: ajuste?.renta != null, otrosDescuentos,
    liquido: centavos(devengado - isss - afp - renta - otrosDescuentos),
  };
}

const COLUMNAS_TOTAL = ['serviciosSinIva', 'comisionServicios', 'productosVendidos', 'comisionProductos', 'salario', 'vacacion', 'comisiones', 'devengado', 'isss', 'afp', 'renta', 'otrosDescuentos', 'liquido'];
export const totalesPlanilla = (filas) => Object.fromEntries(COLUMNAS_TOTAL.map((c) => [c, sumar(filas, c)]));

/** En la segunda quincena de junio y de diciembre la renta lleva recálculo (Decreto 10/2025, art. 1 letra f): por ahora se escribe a mano. */
export const tocaRecalculo = (inicio) => /-(06|12)-16$/.test(inicio);

// --- Aguinaldo y Quincena 25 ---------------------------------------------------------

/** ¿Cumplió `anios` de antigüedad en la fecha? */
const cumplio = (ingreso, anios, fecha) => `${Number(ingreso.slice(0, 4)) + anios}${ingreso.slice(4)}` <= fecha;

/** Dos salarios mínimos: hasta ahí el aguinaldo no paga renta. */
export const AGUINALDO_EXENTO = 817.6;

/**
 * Aguinaldo (arts. 196 a 202 del Código de Trabajo): días de salario según la antigüedad al 12 de diciembre.
 * Menos de un año, proporcional a 15; de 1 a 3 años, 15; de 3 a 10, 19; de 10 en adelante, 21. Sin ISSS ni AFP.
 */
export function aguinaldo({ fechaIngreso, sueldoBaseMensual }, anio) {
  const corte = `${anio}-12-12`;
  const unAnio = `${anio - 1}-12-12`;
  const dias = diasEntre(fechaIngreso > unAnio ? fechaIngreso : unAnio, corte);
  if (dias <= 0) return null; // entró después del corte
  const completo = cumplio(fechaIngreso, 1, corte);
  const factor = !completo ? centavos(dias * 15 / 365) : cumplio(fechaIngreso, 10, corte) ? 21 : cumplio(fechaIngreso, 3, corte) ? 19 : 15;
  return { diasComputados: dias, factor, completo, monto: centavos(sueldoBaseMensual / 30 * factor) };
}

/**
 * Quincena 25 (Decreto 499): la mitad del salario mensual, sin comisiones, del 15 de enero del año anterior al 14 de enero del año en que se paga.
 * Con menos de un año, proporcional a los días. Solo hasta $1,500 de salario mensual. Sin ISSS, AFP ni renta.
 */
export function quincena25({ fechaIngreso, sueldoBaseMensual }, anio) {
  const desde = `${anio - 1}-01-15`;
  const hasta = `${anio}-01-14`;
  if (fechaIngreso > hasta || sueldoBaseMensual > 1500) return null;
  const completo = fechaIngreso <= desde;
  const dias = diasEntre(completo ? desde : fechaIngreso, hasta) + 1;
  return { diasComputados: dias, factor: 0.5, completo, monto: centavos(completo ? sueldoBaseMensual / 2 : sueldoBaseMensual / 2 / 365 * dias) };
}

/** Los días en que se paga cada prestación del año. */
export const FECHAS_PRESTACION = {
  AGUINALDO: (anio) => ({ corte: `${anio}-12-12`, pagoDesde: `${anio}-12-12`, pagoHasta: `${anio}-12-20` }),
  QUINCENA_25: (anio) => ({ corte: `${anio}-01-14`, pagoDesde: `${anio}-01-15`, pagoHasta: `${anio}-01-25` }),
};
