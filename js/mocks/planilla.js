/**
 * Planilla de prueba. Solo se usa con DATOS_PRUEBA.planilla = true (js/config.js). Datos ficticios.
 * Forma y reglas: docs/contrato-api.md → "Comisiones y planilla". El cálculo está en js/utils/planilla.js.
 */
import { centavos } from '../utils/calculos.js';
import { ApiError } from '../utils/authFetch.js';
import { fechaIso } from '../utils/formato.js';
import { EMPLEADOS_PRUEBA } from './empleados.js';
import { NEGOCIO_PRUEBA, REGLAS_PRUEBA } from './configuracion.js';
import { quincenaDe, quincenaSiguiente, quincenaAnterior, sumarDias, lineaPlanilla, totalesPlanilla, aguinaldo, quincena25, FECHAS_PRESTACION } from '../utils/planilla.js';

/** Servicios de cada quincena: [día dentro de la quincena, qué, base sin IVA] y productos: [día, qué, cantidad]. */
const VENTAS = {
  1: { servicios: [[0, 'Keratina', 115.04], [0, 'Corte de cabello', 13.27], [2, 'Balayage', 159.29], [4, 'Tinte completo', 66.37], [6, 'Keratina', 115.04], [8, 'Mechas', 97.35], [10, 'Balayage', 159.29], [11, 'Corte y secado', 22.12], [13, 'Tinte completo', 66.37]], productos: [[2, 'Shampoo de mantenimiento', 2], [8, 'Mascarilla capilar', 1]] },
  2: { servicios: [[0, 'Tinte completo', 66.37], [1, 'Corte y secado', 22.12], [3, 'Mechas', 97.35], [7, 'Keratina', 115.04], [9, 'Tratamiento hidratante', 35.4], [12, 'Balayage', 159.29]], productos: [[3, 'Aceite de argán', 1], [12, 'Shampoo de mantenimiento', 1]] },
  3: { servicios: [[0, 'Corte de cabello', 13.27], [2, 'Tinte completo', 66.37], [5, 'Secado', 17.7], [9, 'Keratina', 115.04], [13, 'Mechas', 97.35]], productos: [[5, 'Mascarilla capilar', 1]] },
  4: { servicios: [[0, 'Manicure', 13.27], [1, 'Pedicure', 17.7], [4, 'Uñas acrílicas', 30.97], [6, 'Manicure', 13.27], [8, 'Uñas acrílicas', 30.97], [11, 'Pedicure', 17.7]], productos: [] },
};

let siguienteComision = 1;
function ventasDe(quincena, hoy) {
  return Object.entries(VENTAS).flatMap(([id, v]) => {
    const fila = (dia, descripcion, datos) => ({ idComision: siguienteComision++, idEmpleado: Number(id), idPlanilla: null, fecha: `${sumarDias(quincena.inicio, dia)}T${10 + (dia % 7)}:15:00-06:00`, descripcion, motivo: 'VENTA', ...datos });
    return [
      ...v.servicios.map(([dia, d, base]) => fila(dia, d, { tipo: 'SERVICIO', baseSinIva: base, porcentaje: 10, cantidad: 1, monto: centavos(base * 0.1) })),
      ...v.productos.map(([dia, d, n]) => fila(dia, d, { tipo: 'PRODUCTO', baseSinIva: centavos(n * 14.16), porcentaje: null, cantidad: n, monto: 2 * n })),
    ];
  }).filter((c) => c.fecha.slice(0, 10) <= hoy);
}

/** Dos quincenas cerradas, la anterior sin cerrar y la de hoy en curso. */
export function estadoPlanillaPrueba(hoy = fechaIso(), empleados = structuredClone(EMPLEADOS_PRUEBA)) {
  const actual = quincenaDe(hoy);
  const anterior = quincenaAnterior(actual);
  const vieja = quincenaAnterior(anterior);
  const masVieja = quincenaAnterior(vieja);
  const p = { hoy, empleados, planillas: [], comisiones: [], ajustes: {}, prestaciones: {}, siguienteId: 1 };
  for (const q of [masVieja, vieja]) {
    p.comisiones.push(...ventasDe(q, hoy));
    cerrarQuincena(p, q.inicio, { totalLiquido: vistaQuincena(p, q.inicio).totales.liquido }, 'Contadora de prueba', `${sumarDias(q.fin, 1)}T09:00:00-06:00`);
  }
  p.planillas[0].contabilizada = true;
  p.comisiones.push(...ventasDe(anterior, hoy), ...ventasDe(actual, hoy));
  // Una factura de la quincena ya pagada que se anuló después: se descuenta en la que sigue
  const tinte = p.comisiones.find((c) => c.idEmpleado === 1 && c.idPlanilla === 2 && c.descripcion === 'Tinte completo');
  p.comisiones.push({ ...tinte, idComision: siguienteComision++, idPlanilla: null, fecha: `${anterior.inicio}T11:40:00-06:00`, motivo: 'ANULACION', baseSinIva: -tinte.baseSinIva, monto: -tinte.monto });
  return p;
}

const exigirInicio = (p, inicio) => {
  if (!/^\d{4}-\d{2}-(01|16)$/.test(inicio)) throw new ApiError(400, 'La quincena empieza el 1 o el 16.', { campos: { inicio: 'Use el 1 o el 16 del mes.' } });
  if (inicio > p.hoy) throw new ApiError(400, 'Esa quincena todavía no empieza.', { campos: { inicio: 'Todavía no empieza.' } });
};
const planillaDe = (p, inicio) => p.planillas.find((x) => x.inicio === inicio);
const cerradas = (p) => p.planillas.filter((x) => x.estado === 'CERRADA').sort((a, b) => a.inicio.localeCompare(b.inicio));
/** La quincena que toca cerrar: la que sigue a la última cerrada (null si nunca se ha cerrado ninguna). */
const porCerrar = (p) => { const u = cerradas(p).at(-1); return u ? quincenaSiguiente(u).inicio : null; };
/** Las comisiones que entran en la quincena: las que no se han pagado, hasta su último día. Las de antes que quedaron sueltas también. */
const pendientes = (p, q) => {
  const planilla = planillaDe(p, q.inicio);
  if (planilla?.estado === 'CERRADA') return p.comisiones.filter((c) => c.idPlanilla === planilla.idPlanilla);
  const desde = porCerrar(p);
  return p.comisiones.filter((c) => c.idPlanilla === null && c.fecha.slice(0, 10) <= q.fin && (desde === null || q.inicio <= desde || c.fecha.slice(0, 10) >= q.inicio));
};

function filasDe(p, q) {
  const comisiones = pendientes(p, q);
  return p.empleados.flatMap((e) => {
    const suyas = comisiones.filter((c) => c.idEmpleado === e.idEmpleado);
    const de = (tipo, clave) => centavos(suyas.filter((c) => c.tipo === tipo).reduce((s, c) => s + c[clave], 0));
    const monto = centavos(de('SERVICIO', 'monto') + de('PRODUCTO', 'monto'));
    const ajuste = p.ajustes[`${q.inicio}/${e.idEmpleado}`] ?? null;
    const linea = lineaPlanilla(e, { comisiones: monto, ajuste, quincena: q, reglas: REGLAS_PRUEBA });
    if (!(e.sueldoBaseMensual > 0 && linea.diasSistema > 0) && !(monto > 0)) return []; // la dueña, y quien ya no está y no tiene comisiones
    return [{
      idEmpleado: e.idEmpleado, nombre: `${e.nombreEmpleado} ${e.apellido}`, puesto: e.puesto, sueldoBaseMensual: e.sueldoBaseMensual, cotizaIsss: Boolean(e.numeroIsss),
      serviciosSinIva: de('SERVICIO', 'baseSinIva'), comisionServicios: de('SERVICIO', 'monto'),
      productosVendidos: suyas.filter((c) => c.tipo === 'PRODUCTO').reduce((s, c) => s + (c.monto < 0 ? -c.cantidad : c.cantidad), 0), comisionProductos: de('PRODUCTO', 'monto'),
      ...linea, ajuste,
    }];
  }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
}

export function vistaQuincena(p, pedida = null) {
  const inicio = pedida ?? (porCerrar(p) && porCerrar(p) <= p.hoy ? porCerrar(p) : quincenaDe(p.hoy).inicio);
  exigirInicio(p, inicio);
  const q = quincenaDe(inicio);
  const planilla = planillaDe(p, inicio);
  const empleados = planilla?.estado === 'CERRADA' ? planilla.detalle : filasDe(p, q);
  return structuredClone({
    idPlanilla: planilla?.idPlanilla ?? null, inicio, fin: q.fin, estado: planilla?.estado ?? 'ABIERTA', cerradaPor: planilla?.cerradaPor ?? null, cerradaEn: planilla?.cerradaEn ?? null,
    contabilizada: Boolean(planilla?.contabilizada), reabrible: planilla?.estado === 'CERRADA' && planilla === cerradas(p).at(-1) && !planilla.contabilizada,
    porCerrar: porCerrar(p), revision: { facturasRechazadas: inicio === quincenaAnterior(quincenaDe(p.hoy)).inicio ? 1 : 0, cajaAbierta: null },
    emisor: { nombre: NEGOCIO_PRUEBA.nombre, nit: NEGOCIO_PRUEBA.nit, nrc: NEGOCIO_PRUEBA.nrc },
    empleados, totales: totalesPlanilla(empleados),
  });
}

export function comisionesDeEmpleado(p, inicio, idEmpleado) {
  exigirInicio(p, inicio);
  return structuredClone(pendientes(p, quincenaDe(inicio)).filter((c) => c.idEmpleado === Number(idEmpleado)).sort((a, b) => b.fecha.localeCompare(a.fecha)));
}

const exigirAbierta = (p, inicio) => {
  if (planillaDe(p, inicio)?.estado === 'CERRADA') throw new ApiError(409, 'Esa quincena ya está cerrada: reábrala primero.', { codigo: 'PLANILLA_CERRADA' });
};

/** Lo que revisa la API en los ajustes; la pantalla usa la misma. */
export function validarAjuste({ diasTrabajados, otrosDescuentos, renta, motivo }) {
  const campos = {};
  if (diasTrabajados !== null && !(Number.isInteger(diasTrabajados) && diasTrabajados >= 0 && diasTrabajados <= 15)) campos.diasTrabajados = 'De 0 a 15 días, sin decimales.';
  for (const [clave, monto] of [['otrosDescuentos', otrosDescuentos], ['renta', renta]]) {
    if (monto !== null && !(Number.isFinite(monto) && monto >= 0 && centavos(monto) === monto)) campos[clave] = 'Un monto de 0 en adelante, con 2 decimales como máximo.';
  }
  if (!motivo && (diasTrabajados !== null || renta !== null || otrosDescuentos > 0)) campos.motivo = 'Escriba por qué se cambia.';
  return campos;
}

export function guardarAjuste(p, inicio, idEmpleado, datos) {
  exigirInicio(p, inicio);
  exigirAbierta(p, inicio);
  const campos = validarAjuste(datos);
  if (Object.keys(campos).length) throw new ApiError(400, 'Revise los datos marcados.', { campos });
  const vacio = datos.diasTrabajados === null && datos.renta === null && !datos.otrosDescuentos && !datos.conVacacion;
  if (vacio) delete p.ajustes[`${inicio}/${idEmpleado}`];
  else p.ajustes[`${inicio}/${idEmpleado}`] = { ...datos };
  return vistaQuincena(p, inicio);
}

export function cerrarQuincena(p, inicio, { totalLiquido }, usuario, cuando = new Date().toISOString()) {
  exigirInicio(p, inicio);
  exigirAbierta(p, inicio);
  const toca = porCerrar(p);
  if (toca && toca !== inicio) throw new ApiError(409, 'Las quincenas se cierran en orden: cierre primero la anterior.', { codigo: 'PLANILLA_EN_ORDEN' });
  const vista = vistaQuincena(p, inicio);
  if (!vista.empleados.length) throw new ApiError(409, 'La planilla no tiene empleados.', { codigo: 'PLANILLA_VACIA' });
  const negativa = vista.empleados.find((e) => e.liquido < 0);
  if (negativa) throw new ApiError(409, `A ${negativa.nombre} los descuentos le pasan de lo devengado: revise sus ajustes.`, { codigo: 'LIQUIDO_NEGATIVO' });
  if (vista.totales.liquido !== totalLiquido) throw new ApiError(409, 'La planilla cambió mientras la revisaba (una venta o una anulación). Revise los montos nuevos y cierre otra vez.', { codigo: 'PLANILLA_CAMBIO' });
  const suyas = pendientes(p, quincenaDe(inicio));
  const idPlanilla = p.siguienteId++;
  p.planillas = p.planillas.filter((x) => x.inicio !== inicio);
  p.planillas.push({ idPlanilla, inicio, fin: vista.fin, estado: 'CERRADA', cerradaPor: usuario, cerradaEn: cuando, contabilizada: false, detalle: vista.empleados });
  for (const c of suyas) c.idPlanilla = idPlanilla;
  return vistaQuincena(p, inicio);
}

export function reabrirQuincena(p, inicio, { motivo }) {
  const vista = vistaQuincena(p, inicio);
  if (!motivo) throw new ApiError(400, 'Escriba el motivo.', { campos: { motivo: 'Escriba el motivo.' } });
  if (vista.contabilizada) throw new ApiError(409, 'Esa planilla ya está contabilizada: borre el borrador o anule la partida primero.', { codigo: 'REGLA_DE_LA_BASE' });
  if (!vista.reabrible) throw new ApiError(409, 'Solo se puede reabrir la última planilla cerrada.', { codigo: 'REGLA_DE_LA_BASE' });
  for (const c of p.comisiones) if (c.idPlanilla === vista.idPlanilla) c.idPlanilla = null;
  p.planillas = p.planillas.filter((x) => x.inicio !== inicio);
  return vistaQuincena(p, inicio);
}

// --- Aguinaldo y Quincena 25 ---------------------------------------------------------

export function vistaPrestacion(p, tipo, anio) {
  const fechas = FECHAS_PRESTACION[tipo](anio);
  const pagadas = p.prestaciones[`${tipo}/${anio}`] ?? [];
  const calcular = tipo === 'AGUINALDO' ? aguinaldo : quincena25;
  const empleados = p.empleados
    .filter((e) => e.sueldoBaseMensual > 0 && (!e.fechaBaja || e.fechaBaja > fechas.corte))
    .flatMap((e) => {
      const pagada = pagadas.find((x) => x.idEmpleado === e.idEmpleado);
      if (pagada) return [pagada];
      const c = calcular(e, anio);
      if (!c && e.fechaIngreso > fechas.corte) return [];
      return [{
        idEmpleado: e.idEmpleado, nombre: `${e.nombreEmpleado} ${e.apellido}`, puesto: e.puesto, fechaIngreso: e.fechaIngreso, sueldoBaseMensual: e.sueldoBaseMensual,
        diasComputados: c?.diasComputados ?? 0, factor: c?.factor ?? 0, completo: c?.completo ?? false, monto: c?.monto ?? 0, aplica: Boolean(c), estado: 'CALCULADA', fechaPago: null,
      }];
    }).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  const total = (filas) => centavos(filas.reduce((s, e) => s + e.monto, 0));
  return structuredClone({
    tipo, anio, ...fechas, emisor: { nombre: NEGOCIO_PRUEBA.nombre, nit: NEGOCIO_PRUEBA.nit, nrc: NEGOCIO_PRUEBA.nrc },
    empleados, total: total(empleados), totalPendiente: total(empleados.filter((e) => e.estado === 'CALCULADA')),
  });
}

export function pagarPrestacion(p, { tipo, anio, fechaPago, total }) {
  const vista = vistaPrestacion(p, tipo, anio);
  if (!fechaPago || fechaPago < vista.pagoDesde || fechaPago > p.hoy) throw new ApiError(400, 'Revise la fecha de pago.', { campos: { fechaPago: `Desde el ${vista.pagoDesde.split('-').reverse().join('/')} y no después de hoy.` } });
  const faltan = vista.empleados.filter((e) => e.aplica && e.estado === 'CALCULADA');
  if (!faltan.length) throw new ApiError(409, 'Ya está marcada como pagada.', { codigo: 'PRESTACION_PAGADA' });
  if (vista.totalPendiente !== total) throw new ApiError(409, 'Los montos cambiaron mientras los revisaba. Revíselos y márquelos otra vez.', { codigo: 'PRESTACION_CAMBIO' });
  p.prestaciones[`${tipo}/${anio}`] = [...(p.prestaciones[`${tipo}/${anio}`] ?? []), ...faltan.map((e) => ({ ...e, estado: 'PAGADA', fechaPago }))];
  return vistaPrestacion(p, tipo, anio);
}
