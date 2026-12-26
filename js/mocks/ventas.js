/**
 * Caja y ventas de prueba. Solo se usan con DATOS_PRUEBA.ventas = true (js/config.js).
 * El estado vive en sessionStorage 'lms.prueba-ventas' (caja actual, ventas cobradas, correlativo del DTE);
 * sin sessionStorage (las pruebas de Node) queda en memoria. Al empezar no hay caja abierta.
 * La caja se cierra sola como en la API (25 dic): pasa a `porContar` hasta que alguien cuente el efectivo.
 * Los errores son ErrorPrueba: ventasService los convierte en ApiError.
 */
import { CLIENTES_PRUEBA } from './clientes.js';
import { PRODUCTOS_PRUEBA } from './inventario.js';
import { HORARIO_SALON_PRUEBA } from './empleados.js';
import { SERVICIOS_PRUEBA } from './servicios.js';
import { calcularVenta, revisarPagos, revisarVenta } from '../utils/venta.js';
import { centavos } from '../utils/calculos.js';
import { cubre, descuentosVenta, promosDelDia, revisarManual } from '../utils/promociones.js';
import { fechaIso } from '../utils/formato.js';
import { atenderCitaPrueba } from './agenda.js';
import { registrarVentaPrueba } from './facturacion.js';

const CLAVE = 'lms.prueba-ventas';

/** GET /api/cuentas-banco: las cuentas corrientes del catálogo (hijas de 11010301 con movimiento), con el número recortado. */
export const CUENTAS_BANCO_PRUEBA = [
  { codigoCuenta: '1101030101', nombre: 'Banco Agrícola', numero: '••••1331' },
  { codigoCuenta: '1101030102', nombre: 'Banco Cuscatlan', numero: '••••9649' },
  { codigoCuenta: '1101030103', nombre: 'Banco BAC', numero: '••••5758' },
];
const IVA_PCT = 13;

export const FORMAS_PAGO_PRUEBA = [
  { idFormaPago: 1, nombre: 'Efectivo', codFormaPagoMh: '01', pideReferencia: false },
  { idFormaPago: 2, nombre: 'Tarjeta de débito', codFormaPagoMh: '02', pideReferencia: true },
  { idFormaPago: 3, nombre: 'Tarjeta de crédito', codFormaPagoMh: '03', pideReferencia: true },
  { idFormaPago: 4, nombre: 'Transferencia', codFormaPagoMh: '05', pideReferencia: true },
];

export class ErrorPrueba extends Error {
  constructor(estado, mensaje, detalle) {
    super(mensaje);
    this.estado = estado;
    this.detalle = detalle;
  }
}

let enMemoria = null;
const inicial = () => ({ caja: null, porContar: [], ultimaCaja: 0, ventas: [], correlativo: 157, ultimaVenta: 0 });

/** Una hora después del cierre del salón del día en que se abrió; si ese día no abre o ya pasó esa hora, a la medianoche. */
export function cierreAutomaticoPrueba(abiertaEn, horario = HORARIO_SALON_PRUEBA) {
  const abierta = new Date(abiertaEn);
  const dia = horario.find((h) => h.diaSemana === (abierta.getDay() || 7));
  if (dia?.abierto) {
    const [h, m] = dia.horaCierra.split(':').map(Number);
    const cierre = new Date(abierta);
    cierre.setHours(h + 1, m, 0, 0);
    if (abierta < cierre) return cierre.toISOString();
  }
  const medianoche = new Date(abierta);
  medianoche.setHours(24, 0, 0, 0);
  return medianoche.toISOString();
}

function leer(ahora = new Date()) {
  let estado = null;
  try {
    estado = JSON.parse(sessionStorage.getItem(CLAVE));
  } catch { /* sin sessionStorage: se usa la memoria */ }
  estado ??= (enMemoria ??= inicial());
  estado.porContar ??= [];
  const cierre = estado.caja && cierreAutomaticoPrueba(estado.caja.abiertaEn);
  if (cierre && ahora >= new Date(cierre)) {
    estado.porContar.push({ ...estado.caja, cerradaEn: cierre });
    estado.caja = null;
  }
  return estado;
}

function guardar(estado) {
  enMemoria = estado;
  try { sessionStorage.setItem(CLAVE, JSON.stringify(estado)); } catch { /* queda en memoria */ }
}

const esEfectivo = (idFormaPago) => FORMAS_PAGO_PRUEBA.find((f) => f.idFormaPago === Number(idFormaPago))?.codFormaPagoMh === '01';

function resumen(estado, caja = estado.caja) {
  const suyas = estado.ventas.filter((v) => v.idCaja === caja.idCaja);
  const pagos = suyas.flatMap((v) => v.pagos);
  const efectivo = centavos(pagos.filter((p) => esEfectivo(p.idFormaPago)).reduce((s, p) => s + p.monto, 0));
  return {
    idCaja: caja.idCaja, abiertaEn: caja.abiertaEn, fondoInicial: caja.fondoInicial, usuarioApertura: caja.usuarioApertura,
    ventas: suyas.length, totalVentas: centavos(suyas.reduce((s, v) => s + v.total, 0)),
    porFormaPago: FORMAS_PAGO_PRUEBA.map((f) => ({
      idFormaPago: f.idFormaPago, nombre: f.nombre,
      monto: centavos(pagos.filter((p) => p.idFormaPago === f.idFormaPago).reduce((s, p) => s + p.monto, 0)),
    })),
    efectivoEsperado: centavos(caja.fondoInicial + efectivo),
    cierreAutomatico: caja.cerradaEn ? null : cierreAutomaticoPrueba(caja.abiertaEn), cerradaEn: caja.cerradaEn ?? null,
  };
}

export function cajaActualPrueba(ahora) {
  const estado = leer(ahora);
  return { caja: estado.caja ? resumen(estado) : null, porContar: estado.porContar.map((c) => resumen(estado, c)) };
}

export function abrirCajaPrueba({ fondoInicial }, usuarioApertura = '') {
  const estado = leer();
  if (estado.caja) throw new ErrorPrueba(409, 'Ya hay una caja abierta.', { codigo: 'CAJA_ABIERTA' });
  const fondo = Number(fondoInicial);
  if (!(fondo >= 0) || centavos(fondo) !== fondo) throw new ErrorPrueba(400, 'Revise el fondo inicial.', { campos: { fondoInicial: 'Escriba un monto de cero o más, con dos decimales como máximo.' } });
  estado.caja = { idCaja: ++estado.ultimaCaja, abiertaEn: new Date().toISOString(), fondoInicial: fondo, usuarioApertura };
  guardar(estado);
  return resumen(estado);
}

export function cerrarCajaPrueba(idCaja, { efectivoContado }) {
  const estado = leer();
  const caja = [estado.caja, ...estado.porContar].find((c) => c?.idCaja === Number(idCaja));
  if (!caja) throw new ErrorPrueba(409, 'Esa caja ya está cerrada.', { codigo: 'CAJA_CERRADA' });
  const contado = Number(efectivoContado);
  if (!(contado >= 0) || centavos(contado) !== contado) throw new ErrorPrueba(400, 'Revise el efectivo contado.', { campos: { efectivoContado: 'Escriba el efectivo que contó, con dos decimales como máximo.' } });
  const { efectivoEsperado } = resumen(estado, caja);
  if (caja === estado.caja) estado.caja = null;
  else estado.porContar = estado.porContar.filter((c) => c !== caja);
  guardar(estado);
  return { idCaja: Number(idCaja), efectivoEsperado, efectivoContado: contado, diferencia: centavos(contado - efectivoEsperado), cerradaEn: caja.cerradaEn ?? new Date().toISOString() };
}

const existencia = (idProducto) => {
  const p = PRODUCTOS_PRUEBA.find((x) => x.idProducto === idProducto);
  return p ? { nombre: p.nombreProducto, cantidad: p.lotes.reduce((s, l) => s + l.cantidadDisponible, 0) } : { nombre: 'ese producto', cantidad: 0 };
};

/** Lo que necesita `cubre`: la marca del producto y la especialidad del servicio, más el precio base (en un "desde", el del catálogo). */
function articuloDe(l) {
  if (l.idServicio) {
    const s = SERVICIOS_PRUEBA.find((x) => x.idServicio === l.idServicio);
    return { idEspecialidad: s?.idEspecialidad, base: s?.precio };
  }
  return { idMarca: PRODUCTOS_PRUEBA.find((x) => x.idProducto === l.idProducto)?.idMarca };
}

/** Falso DTE: mismo formato que el real. Como no se habla con Hacienda, queda PENDIENTE y sin sello (igual que la API mientras no transmita). */
function dtePrueba(tipoDte, correlativo) {
  const ahora = new Date();
  const dos = (n) => String(n).padStart(2, '0');
  return {
    tipoDte, numeroControl: `DTE-${tipoDte}-M001P001-${String(correlativo).padStart(15, '0')}`,
    codigoGeneracion: crypto.randomUUID().toUpperCase(), estado: 'PENDIENTE', selloRecibido: null,
    fecEmi: `${ahora.getFullYear()}-${dos(ahora.getMonth() + 1)}-${dos(ahora.getDate())}`,
    horEmi: `${dos(ahora.getHours())}:${dos(ahora.getMinutes())}:${dos(ahora.getSeconds())}`,
  };
}

/** Siguiente número de control: un solo consecutivo para todos los tipos de documento. */
export function tomarCorrelativoPrueba() {
  const estado = leer();
  const numero = ++estado.correlativo;
  guardar(estado);
  return numero;
}

/**
 * `real`, cuando productos, servicios o clientes vienen de la API (Vercel):
 * { existencias: { [idProducto]: { nombre, cantidad } }, cliente, renglones: { P3 | S2: { codigo, descripcion } } }
 * `promociones`: las de GET /api/promociones. La línea dice cuál se le aplicó y aquí se vuelve a calcular cuánto baja.
 */
export function cobrarPrueba(venta, real = {}, promociones = []) {
  const estado = leer();
  if (!estado.caja) throw new ErrorPrueba(409, 'Abra la caja para poder cobrar.', { codigo: 'CAJA_CERRADA' });
  const { tipoDte, idCliente, detalle, pagos } = venta;
  const cliente = real.cliente ?? (idCliente ? CLIENTES_PRUEBA.find((c) => c.idCliente === Number(idCliente)) : null);
  const lineas = detalle.map((l) => ({
    ...l, ...articuloDe(l), cantidad: Number(l.cantidad), precioUnitario: Number(l.precioUnitario),
    manual: l.descuentoTipo ? { tipo: l.descuentoTipo, valor: Number(l.descuentoValor), motivo: l.motivoDescuento } : null,
  }));
  const { campos } = revisarVenta({ tipoDte, cliente, lineas });
  const usadas = new Set(lineas.map((l) => l.idPromocion).filter(Boolean));
  const vigentes = promosDelDia(promociones, fechaIso()).filter((p) => usadas.has(p.idPromocion));
  if (lineas.some((l) => l.idPromocion && !vigentes.some((p) => p.idPromocion === l.idPromocion && cubre(p, l)))) {
    throw new ErrorPrueba(409, 'Una promoción de esta venta ya no está vigente. Revise los precios.', { codigo: 'PROMOCION_NO_VIGENTE' });
  }
  descuentosVenta(lineas, vigentes).forEach((d, i) => {
    lineas[i].descuento = d.descuento;
    const error = lineas[i].manual && Object.values(revisarManual(lineas[i].manual, d.neto))[0];
    if (error) campos[`descuento-${i}`] = error;
  });
  if (Object.keys(campos).length) throw new ErrorPrueba(400, 'Revise los datos de la venta.', { campos });
  const calculo = calcularVenta({ tipoDte, lineas, ivaPct: IVA_PCT });
  const { errores, falta, cambio } = revisarPagos(calculo.total, pagos, FORMAS_PAGO_PRUEBA, CUENTAS_BANCO_PRUEBA);
  if (Object.keys(errores).length || falta > 0) {
    const porPago = Object.fromEntries(Object.entries(errores).map(([i, t]) => [`pago-${i}`, t]));
    if (falta > 0 && !Object.keys(errores).length) porPago.pagos = `Faltan $${falta.toFixed(2)} por cobrar.`;
    throw new ErrorPrueba(400, 'Revise los pagos.', { campos: porPago });
  }
  for (const l of lineas.filter((x) => x.idProducto)) {
    const { nombre, cantidad } = real.existencias?.[l.idProducto] ?? existencia(l.idProducto);
    if (l.cantidad > cantidad) throw new ErrorPrueba(409, `De ${nombre} solo quedan ${cantidad} unidades`, { codigo: 'STOCK_INSUFICIENTE' });
  }
  // Antes de anotar nada: si la cita no se puede cobrar, falla (409) sin dejar la venta a medias
  if (venta.idCita) atenderCitaPrueba(venta.idCita, estado.ultimaVenta + 1);
  const dte = dtePrueba(tipoDte, ++estado.correlativo);
  const idVenta = ++estado.ultimaVenta;
  // Aparece en Facturación
  const entradas = lineas.map((l) => ({ ...l, ...real.renglones?.[l.idServicio ? `S${l.idServicio}` : `P${l.idProducto}`] }));
  Object.assign(dte, registrarVentaPrueba({ idVenta, dte, cliente, lineas: entradas, pagos, cobradoPor: estado.caja.usuarioApertura }));
  estado.ventas.push({
    idVenta, idCaja: estado.caja.idCaja, total: calculo.total,
    pagos: pagos.map((p) => ({ idFormaPago: Number(p.idFormaPago), monto: Number(p.monto), codigoCuentaBanco: p.codigoCuentaBanco ?? null })),
  });
  guardar(estado);
  return { idVenta, tipoDte, subtotalSinIva: calculo.subtotalSinIva, iva: calculo.iva, descuento: calculo.descuento, total: calculo.total, cambio, dte };
}
