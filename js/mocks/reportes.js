/**
 * Ventas de prueba para el reporte (GET /api/reportes/ventas). Solo con DATOS_PRUEBA.reportes = true (js/config.js).
 * Se generan una vez, con semilla fija por día: las mismas cifras en cada carga.
 */
import { centavos, sinIva } from '../utils/calculos.js';
import { fechaIso } from '../utils/formato.js';
import { diaSemana } from '../utils/agenda.js';
import { periodoComparacion } from '../utils/reportesVentas.js';
import { ErrorPrueba, FORMAS_PAGO_PRUEBA } from './ventas.js';
import { SERVICIOS_PRUEBA } from './servicios.js';
import { PRODUCTOS_PRUEBA } from './inventario.js';
import { EMPLEADOS_PRUEBA, HORARIO_SALON_PRUEBA } from './empleados.js';

const IVA_PCT = 13;
const DIAS_ATRAS = 120;
const estilistas = EMPLEADOS_PRUEBA.filter((e) => e.especialidades.length);

/** PRNG con semilla (mulberry32): devuelve () => número en [0, 1). */
function prng(semilla) {
  let a = semilla;
  return () => {
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let memo = null;

/** { ventas, reembolsos } de los últimos ~120 días: domingos sin ventas, 2–8 el resto, ~3 % ANULADA, ~2 % con reembolso. */
export function datosReportePrueba() {
  if (memo) return memo;
  const ventas = [];
  const reembolsos = [];
  const hoy = fechaIso();
  for (let d = DIAS_ATRAS; d >= 0; d--) {
    const fecha = fechaIso(hoy, -d);
    if (diaSemana(fecha) === 7) continue;
    const azar = prng(Number(fecha.replaceAll('-', '')));
    const elige = (lista) => lista[Math.floor(azar() * lista.length)];
    const cuantas = 2 + Math.floor(azar() * 7);
    for (let i = 0; i < cuantas; i++) {
      const lineas = Array.from({ length: 1 + Math.floor(azar() * 3) }, () => {
        if (azar() < 0.8) {
          const s = elige(SERVICIOS_PRUEBA);
          const e = elige(estilistas.filter((x) => x.especialidades.includes(s.idEspecialidad)));
          return { tipo: 'SERVICIO', id: s.idServicio, nombre: s.nombreServicio, idEmpleado: e.idEmpleado, cantidad: 1, neto: s.precio, sinIva: sinIva(s.precio, IVA_PCT), costoPeps: 0 };
        }
        const p = elige(PRODUCTOS_PRUEBA.filter((x) => x.activo));
        const cantidad = 1 + Math.floor(azar() * 2);
        const neto = centavos(p.precioVenta * cantidad);
        const sin = sinIva(neto, IVA_PCT);
        const costo = p.lotes?.at(-1)?.costoUnitario;
        return { tipo: 'PRODUCTO', id: p.idProducto, nombre: p.nombreProducto, idEmpleado: elige(estilistas).idEmpleado, cantidad, neto, sinIva: sin, costoPeps: centavos(costo != null ? costo * cantidad : sin * 0.45) };
      });
      const total = centavos(lineas.reduce((a, l) => a + l.neto, 0));
      const estado = azar() < 0.03 ? 'ANULADA' : 'COBRADA';
      ventas.push({ fecha, estado, total, lineas, pagos: [{ idFormaPago: elige(FORMAS_PAGO_PRUEBA).idFormaPago, monto: total }] });
      if (estado === 'COBRADA' && azar() < 0.02) reembolsos.push({ fecha: fechaIso(fecha, d > 0 ? 1 : 0), monto: lineas[0].neto });
    }
  }
  return (memo = { ventas, reembolsos });
}

const valida = (f) => /^\d{4}-\d{2}-\d{2}$/.test(f) && fechaIso(f) === f;
const suma = (lista, f) => centavos(lista.reduce((a, x) => a + f(x), 0));

/** Agrupa por clave, sumando con `sumar` sobre una fila creada con `nuevo`. */
function agrupar(lista, clave, nuevo, sumar) {
  const mapa = new Map();
  for (const x of lista) {
    const k = clave(x);
    if (!mapa.has(k)) mapa.set(k, nuevo(x));
    sumar(mapa.get(k), x);
  }
  return [...mapa.values()];
}

/** Ventas COBRADA del tramo, reembolsos creados en él y el neto (con IVA). */
function tramo({ ventas, reembolsos }, desde, hasta) {
  const dentro = (f) => f >= desde && f <= hasta;
  const cobradas = ventas.filter((v) => v.estado === 'COBRADA' && dentro(v.fecha));
  const reemb = suma(reembolsos.filter((r) => dentro(r.fecha)), (r) => r.monto);
  return { cobradas, reemb, neto: centavos(suma(cobradas, (v) => v.total) - reemb) };
}

/** GET /api/reportes/ventas?desde&hasta → el reporte; 400 con campos si las fechas no sirven. */
export function reporteVentasPrueba(desde, hasta) {
  const campos = {};
  if (!valida(desde)) campos.desde = 'Escribe una fecha válida.';
  if (!valida(hasta)) campos.hasta = 'Escribe una fecha válida.';
  if (!campos.desde && !campos.hasta) {
    if (desde > hasta) campos.hasta = 'La fecha final no puede ser anterior a la inicial.';
    else if ((new Date(`${hasta}T00:00:00`) - new Date(`${desde}T00:00:00`)) / 864e5 > 365) campos.hasta = 'El rango máximo es de un año.';
  }
  if (Object.keys(campos).length) throw new ErrorPrueba(400, 'Revisa las fechas.', { campos });

  const datos = datosReportePrueba();
  const { cobradas, reemb, neto } = tramo(datos, desde, hasta);
  const lineas = cobradas.flatMap((v) => v.lineas);
  const servicios = lineas.filter((l) => l.tipo === 'SERVICIO');
  const productos = lineas.filter((l) => l.tipo === 'PRODUCTO');
  const montoServicios = suma(servicios, (l) => l.neto);
  const montoProductos = suma(productos, (l) => l.neto);

  const porDia = [];
  for (let f = desde; f <= hasta; f = fechaIso(f, 1)) {
    porDia.push({
      fecha: f,
      total: suma(cobradas.filter((v) => v.fecha === f), (v) => v.total),
      abierto: HORARIO_SALON_PRUEBA.find((h) => h.diaSemana === diaSemana(f))?.abierto ?? false,
    });
  }
  const pagos = cobradas.flatMap((v) => v.pagos);
  const formasPago = FORMAS_PAGO_PRUEBA
    .map((f) => ({ idFormaPago: f.idFormaPago, nombre: f.nombre, monto: suma(pagos.filter((p) => p.idFormaPago === f.idFormaPago), (p) => p.monto) }))
    .filter((f) => f.monto > 0).sort((a, b) => b.monto - a.monto);
  const porPersona = agrupar(lineas, (l) => l.idEmpleado, (l) => {
    const e = EMPLEADOS_PRUEBA.find((x) => x.idEmpleado === l.idEmpleado);
    return { idEmpleado: e.idEmpleado, nombre: `${e.nombreEmpleado} ${e.apellido}`, servicios: 0, montoServicios: 0, productos: 0, montoProductos: 0 };
  }, (p, l) => {
    const [n, m] = l.tipo === 'SERVICIO' ? ['servicios', 'montoServicios'] : ['productos', 'montoProductos'];
    p[n] += l.cantidad;
    p[m] = centavos(p[m] + l.neto);
  }).sort((a, b) => b.montoServicios - a.montoServicios);
  const masVendidos = (ls, idClave) => agrupar(ls, (l) => l.id, (l) => ({ [idClave]: l.id, nombre: l.nombre, veces: 0, monto: 0 }),
    (t, l) => { t.veces += l.cantidad; t.monto = centavos(t.monto + l.neto); })
    .sort((a, b) => b.monto - a.monto).slice(0, 5);

  const previo = periodoComparacion(desde, hasta);
  return {
    desde, hasta, ventas: neto, servicios: montoServicios, productos: montoProductos, reembolsos: reemb,
    gananciaProductos: suma(productos, (l) => l.sinIva - l.costoPeps),
    numeroVentas: cobradas.length,
    ticketPromedio: cobradas.length ? centavos((montoServicios + montoProductos) / cobradas.length) : 0,
    comparacion: { ...previo, ventas: tramo(datos, previo.desde, previo.hasta).neto },
    porDia, formasPago, porPersona,
    masVendidos: { servicios: masVendidos(servicios, 'idServicio'), productos: masVendidos(productos, 'idProducto') },
  };
}
