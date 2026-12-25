/**
 * promociones.js — Ligia Manzano Salón
 * Reglas de las promociones (tb_promociones, tb_promocion_articulos, tb_promocion_fechas) y del descuento a mano de cada
 * línea del punto de venta. Puro, sin DOM. El backend hace lo mismo y es el que vale. Prueba: npm test
 *
 * Plantilla: { idPromocion, nombre, tipo, valor, lleva, paga, alcance, ids, activo, fechas: [{ idFecha, desde, hasta, dias }] }
 *   tipo     PORCENTAJE (valor 20 = 20 %) · MONTO (valor en dólares por unidad) · PRECIO_ESPECIAL (valor = precio de la unidad)
 *            · LLEVA_PAGA (lleva 2, paga 1 = 2x1). Los montos son con IVA, como los precios del catálogo.
 *   alcance  PRODUCTO · MARCA · SERVICIO · ESPECIALIDAD; `ids` = los elegidos de ese catálogo
 *   fechas   hasta null = sin fecha de fin; dias = 1 (lunes) a 7 (domingo), [] = todos los días
 * Artículo: { idProducto, idMarca } o { idServicio, idEspecialidad }.
 */
import { centavos, sinIva } from './calculos.js';
import { diaSemana } from './agenda.js';
import { dinero, fechaIso, fechaCorta } from './formato.js';
import { existencia, salidaPeps } from './peps.js';

export const DIAS = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo'];
const LLAVE = { PRODUCTO: 'idProducto', MARCA: 'idMarca', SERVICIO: 'idServicio', ESPECIALIDAD: 'idEspecialidad' };
const suma = (xs) => centavos(xs.reduce((a, b) => a + b, 0));
const dosDecimales = (n) => Number.isFinite(n) && centavos(n) === n;

// --- Cuándo ------------------------------------------------------------------

export const rige = (f, fecha) => f.desde <= fecha && (!f.hasta || fecha <= f.hasta) && (!f.dias.length || f.dias.includes(diaSemana(fecha)));

/** Las promociones activas que valen ese día ('AAAA-MM-DD'). */
export const promosDelDia = (promos, fecha) => promos.filter((p) => p.activo && p.fechas.some((f) => rige(f, fecha)));

/** INACTIVA · VIGENTE (hoy) · PROGRAMADA (algún día que viene) · TERMINADA · SIN_FECHAS */
export function estadoPromo(p, hoy) {
  if (!p.activo) return 'INACTIVA';
  if (p.fechas.some((f) => rige(f, hoy))) return 'VIGENTE';
  if (p.fechas.some((f) => !f.hasta || f.hasta > hoy)) return 'PROGRAMADA';
  return p.fechas.length ? 'TERMINADA' : 'SIN_FECHAS';
}

/** Los días, de `desde` en adelante, en que las promociones no son las mismas que el día anterior. */
export function cambios(promos, desde, dias) {
  const lista = [];
  let antes = promosDelDia(promos, fechaIso(desde, -1));
  for (let i = 0; i < dias; i++) {
    const fecha = fechaIso(desde, i);
    const ahora = promosDelDia(promos, fecha);
    const empiezan = ahora.filter((p) => !antes.includes(p));
    const terminan = antes.filter((p) => !ahora.includes(p));
    if (empiezan.length || terminan.length) lista.push({ fecha, empiezan, terminan });
    antes = ahora;
  }
  return lista;
}

/**
 * Las barras de una semana del calendario: cada racha de días seguidos de una promoción, en el primer carril libre.
 * @returns {{promo: object, columna: number, largo: number, carril: number}[]} columna de 1 (lunes) a 7
 */
export function barrasSemana(promos, fechas) {
  const porDia = fechas.map((f) => promosDelDia(promos, f));
  const barras = [];
  const ocupado = []; // carril → última columna ocupada
  for (let d = 0; d < 7; d++) {
    for (const promo of porDia[d]) {
      if (d && porDia[d - 1].includes(promo)) continue;
      let largo = 1;
      while (d + largo < 7 && porDia[d + largo].includes(promo)) largo++;
      let carril = ocupado.findIndex((fin) => fin <= d);
      if (carril < 0) carril = ocupado.length;
      ocupado[carril] = d + largo;
      barras.push({ promo, columna: d + 1, largo, carril });
    }
  }
  return barras;
}

const enLista = (xs) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} y ${xs.at(-1)}`);

/** 'Todos los martes, desde el 1 dic' · 'Del 22 dic al 28 dic' · 'Jueves y viernes, del 1 dic al 31 dic' */
export function textoFechas(f) {
  const rango = f.hasta ? (f.desde === f.hasta ? `el ${fechaCorta(f.desde)}` : `del ${fechaCorta(f.desde)} al ${fechaCorta(f.hasta)}`) : `desde el ${fechaCorta(f.desde)}`;
  const limpio = rango.replace('del Hoy', 'de hoy').replace('el Hoy', 'hoy').replace('al Hoy', 'a hoy');
  if (!f.dias.length) return limpio[0].toUpperCase() + limpio.slice(1);
  // lunes a viernes no cambian en plural; sábado y domingo sí
  const dias = enLista([...f.dias].sort().map((d) => (d > 5 ? `${DIAS[d - 1]}s` : DIAS[d - 1])));
  return `Todos los ${dias}, ${limpio}`;
}

// --- Cuánto ------------------------------------------------------------------

/** '20 % menos' · '$3.00 menos' · 'a $5.00' · '2x1' */
export function textoTipo({ tipo, valor, lleva, paga }) {
  if (tipo === 'PORCENTAJE') return `${valor} % menos`;
  if (tipo === 'MONTO') return `${dinero(valor)} menos`;
  if (tipo === 'PRECIO_ESPECIAL') return `a ${dinero(valor)}`;
  return `${lleva}x${paga}`;
}

export const cubre = (p, articulo) => p.ids.includes(articulo[LLAVE[p.alcance]]);

/**
 * Descuento (con IVA) de cada línea de UN MISMO artículo con una promoción.
 * En el 2x1 cuentan las unidades de todas sus líneas, salen gratis las más baratas y lo que se rebaja se reparte entre
 * las líneas: así ninguna queda en $0 (Hacienda) y, si dos personas hicieron el servicio, las dos ganan comisión.
 */
export function descuentosDe(p, lineas) {
  if (p.tipo === 'LLEVA_PAGA') {
    const unidades = lineas.flatMap((l) => Array(l.cantidad).fill(l.precioUnitario)).sort((a, b) => a - b);
    const gratis = suma(unidades.slice(0, Math.floor(unidades.length / p.lleva) * (p.lleva - p.paga)));
    const total = suma(unidades);
    let usado = 0;
    return lineas.map((l, i) => {
      const parte = i === lineas.length - 1 ? centavos(gratis - usado) : centavos(total ? gratis * l.precioUnitario * l.cantidad / total : 0);
      usado = centavos(usado + parte);
      return parte;
    });
  }
  return lineas.map(({ precioUnitario, base = precioUnitario, cantidad }) => {
    if (p.tipo === 'PORCENTAJE') return centavos(precioUnitario * cantidad * p.valor / 100);
    // Si el artículo ya vale eso o menos, la promoción no le cambia nada (nunca queda en $0 ni sube)
    if (p.tipo === 'MONTO') return precioUnitario > p.valor ? centavos(p.valor * cantidad) : 0;
    // Precio "desde": se rebaja lo mismo que al precio base; lo que se cobró de más por el largo del cabello se queda
    return base > p.valor ? centavos((base - p.valor) * cantidad) : 0;
  });
}

/** La promoción de cada línea: la que más le baja a ese artículo. No se suman entre sí. */
export function aplicarPromociones(lineas, promos) {
  const salida = lineas.map(() => ({ promo: null, descuento: 0 }));
  const grupos = Map.groupBy(lineas.map((_, i) => i), (i) => (lineas[i].idServicio ? `S${lineas[i].idServicio}` : `P${lineas[i].idProducto}`));
  for (const indices of grupos.values()) {
    const suyas = indices.map((i) => lineas[i]);
    let mejor = 0;
    for (const promo of promos.filter((p) => cubre(p, suyas[0]))) {
      const partes = descuentosDe(promo, suyas);
      if (suma(partes) <= mejor) continue;
      mejor = suma(partes);
      indices.forEach((i, k) => { salida[i] = partes[k] ? { promo, descuento: partes[k] } : { promo: null, descuento: 0 }; });
    }
  }
  return salida;
}

/** El descuento que escribe recepción en una línea: sobre lo que queda después de la promoción. */
export const montoManual = (manual, neto) => (!manual ? 0 : manual.tipo === 'PORCENTAJE' ? centavos(neto * manual.valor / 100) : manual.valor);

/** Revisa el descuento a mano de una línea que vale `neto`. Devuelve { valor?, motivo? } con los errores. */
export function revisarManual({ tipo, valor, motivo }, neto) {
  const errores = {};
  if (!(valor > 0) || !dosDecimales(valor)) errores.valor = 'Escriba un número mayor que cero, con dos decimales como máximo.';
  else if (tipo === 'PORCENTAJE' && valor >= 100) errores.valor = 'El porcentaje tiene que ser menor que 100.';
  else if (montoManual({ tipo, valor }, neto) >= neto) errores.valor = `El descuento tiene que ser menor que ${dinero(neto)}, lo que vale la línea.`;
  if (!String(motivo ?? '').trim()) errores.motivo = 'Escriba el motivo del descuento.';
  return errores;
}

/**
 * Descuento de cada línea de la venta: primero la promoción y después el de a mano.
 * @param {object[]} lineas artículo + { precioUnitario, base, cantidad, manual: null | { tipo, valor, motivo } }
 * @returns {{promo: object|null, dePromocion: number, manual: number, neto: number, descuento: number}[]} montos con IVA;
 *          neto = lo que valía la línea antes del descuento a mano
 */
export function descuentosVenta(lineas, promos) {
  return aplicarPromociones(lineas, promos).map(({ promo, descuento }, i) => {
    const neto = centavos(lineas[i].precioUnitario * lineas[i].cantidad - descuento);
    const manual = montoManual(lineas[i].manual, neto);
    return { promo, dePromocion: descuento, manual, neto, descuento: centavos(descuento + manual) };
  });
}

/** Cuántas unidades le faltan a un artículo para que se active su 2x1 (null si no tiene o ya se activó). */
export function faltaParaLlevar(articulo, unidades, promos) {
  const p = promos.find((x) => x.tipo === 'LLEVA_PAGA' && cubre(x, articulo));
  return p && unidades % p.lleva ? { promo: p, faltan: p.lleva - (unidades % p.lleva) } : null;
}

/**
 * Qué le hace la promoción al inventario y a la ganancia de un producto: las unidades que salen por PEPS (en un 2x1 salen
 * las dos, cada una de su lote y con su costo) contra lo que se cobra por ellas.
 * @param {{precioVenta: number, comisionFija: number, lotes: object[]}} producto ficha de GET /api/productos/{id}
 * @returns {null | {cantidad, partes, costo, normal: {cobra, sinIva, comision, queda}, promo: {…}}} null si no hay existencia para una
 */
export function efectoPeps(p, producto, ivaPct = 13) {
  const cantidad = p.tipo === 'LLEVA_PAGA' ? p.lleva : 1;
  if (existencia(producto.lotes) < cantidad) return null;
  const { partes, costo } = salidaPeps(producto.lotes, cantidad);
  const comision = centavos(producto.comisionFija * cantidad);
  const cuenta = (cobra) => ({ cobra, sinIva: sinIva(cobra, ivaPct), comision, queda: centavos(sinIva(cobra, ivaPct) - costo - comision) });
  const normal = centavos(producto.precioVenta * cantidad);
  const [descuento] = descuentosDe(p, [{ precioUnitario: producto.precioVenta, cantidad }]);
  return { cantidad, partes, costo, normal: cuenta(normal), promo: cuenta(centavos(normal - descuento)) };
}

// --- Revisión de los formularios ----------------------------------------------

export function revisarPromocion(d) {
  const e = {};
  if (!d.nombre) e.nombre = 'Escriba un nombre para reconocerla.';
  if (d.tipo === 'LLEVA_PAGA') {
    if (!Number.isInteger(d.lleva) || d.lleva < 2 || d.lleva > 12) e.lleva = 'De 2 a 12 unidades.';
    if (!Number.isInteger(d.paga) || d.paga < 1) e.paga = 'Al menos 1.';
    else if (!e.lleva && d.paga >= d.lleva) e.paga = `Tiene que ser menor que lo que lleva (${d.lleva}).`;
  } else if (!(d.valor > 0) || !dosDecimales(d.valor)) e.valor = 'Escriba un número mayor que cero, con dos decimales como máximo.';
  else if (d.tipo === 'PORCENTAJE' && d.valor >= 100) e.valor = 'El porcentaje tiene que ser menor que 100.';
  else if (d.valor > 9999.99) e.valor = 'Revise el monto: es demasiado alto.';
  if (!d.ids.length) e.ids = 'Elija al menos uno.';
  return e;
}

/** `modo`: SEMANAL (ciertos días, con o sin fin) · SEMANA (una semana) · TEMPORADA (de una fecha a otra). */
export function revisarFechas({ desde, hasta, dias }, modo) {
  const e = {};
  if (!desde) e.desde = 'Elija la fecha.';
  if (modo === 'TEMPORADA' && !hasta) e.hasta = 'Elija hasta cuándo.';
  if (desde && hasta && hasta < desde) e.hasta = 'Tiene que ser igual o después de la fecha de inicio.';
  if (modo === 'SEMANAL' && !dias.length) e.dias = 'Elija al menos un día.';
  else if (!Object.keys(e).length && hasta) {
    // Un rango corto puede no tener ninguno de los días marcados: la promoción nunca saldría
    const nunca = !Array.from({ length: 7 }, (_, i) => fechaIso(desde, i)).some((f) => rige({ desde, hasta, dias }, f));
    if (nunca) e.dias = 'En esas fechas no cae ninguno de los días elegidos.';
  }
  return e;
}

/** Lunes a domingo de la semana de una fecha. */
export function semanaDe(fecha) {
  const lunes = fechaIso(fecha, 1 - diaSemana(fecha));
  return { desde: lunes, hasta: fechaIso(lunes, 6) };
}
