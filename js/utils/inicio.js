/**
 * inicio.js — Ligia Manzano Salón
 * Cálculos del dashboard de inicio (sin DOM ni fetch): citas por cobrar, estado de las estilistas, próximas citas
 * y la lista de «Requiere atención». Todas reciben `ahora` para poder probarse. Prueba: npm test
 */
import { plural, fechaIso, fechaCorta, MESES } from './formato.js';
import { rechazoVencido, seEmiteDeNuevo, numeroCorto } from './dte.js';
import { textoPorContar } from './venta.js';

const ACTIVAS = ['AGENDADA', 'EN_CURSO'];
const vigente = (c) => c.estado !== 'CANCELADA' && c.estado !== 'NO_VINO';
/** Cierra con punto sin duplicar el de «p. m.». */
const punto = (t) => (t.endsWith('.') ? t : `${t}.`);
const nombreCorto = (cliente) => `${cliente.nombre} ${cliente.apellido ? `${cliente.apellido[0]}.` : ''}`.trim();

/** '1:20 p. m.' */
export const hora = (valor) => new Date(valor).toLocaleTimeString('es-SV', { hour: 'numeric', minute: '2-digit', hour12: true });

/** Citas AGENDADA o EN_CURSO que ya terminaron y siguen sin venta. */
export const citasPorCobrar = (citas, ahora = new Date()) =>
  citas.filter((c) => ACTIVAS.includes(c.estado) && new Date(c.fin) < ahora && !c.idVenta);

/** Citas que todavía no terminan y tienen algún servicio sin estilista. */
export const citasSinEstilista = (citas, ahora = new Date()) =>
  citas.filter((c) => ACTIVAS.includes(c.estado) && new Date(c.fin) >= ahora && c.servicios.some((s) => s.idEmpleado === null));

/**
 * Qué hace cada estilista ahora: { idEmpleado, nombre, ocupada, con, servicio, hasta } si atiende,
 * o { …, ocupada: false, proxima } con la hora de su próxima cita (null si no tiene más hoy).
 */
export function estadoEstilistas(estilistas, citas, ahora = new Date()) {
  const tramos = citas.filter(vigente).flatMap((c) => c.servicios.map((s) => ({ ...s, cliente: c.cliente })));
  return estilistas.map((e) => {
    const mios = tramos.filter((s) => s.idEmpleado === e.idEmpleado).sort((a, b) => new Date(a.inicio) - new Date(b.inicio));
    const actual = mios.find((s) => new Date(s.inicio) <= ahora && ahora < new Date(s.fin));
    if (actual) return { idEmpleado: e.idEmpleado, nombre: e.nombre, ocupada: true, con: nombreCorto(actual.cliente), servicio: actual.nombreServicio, hasta: actual.fin };
    const siguiente = mios.find((s) => new Date(s.inicio) > ahora);
    return { idEmpleado: e.idEmpleado, nombre: e.nombre, ocupada: false, proxima: siguiente?.inicio ?? null };
  });
}

/**
 * Las citas de hoy para «Ahora en el salón», sin canceladas: primero las en curso y por venir (en orden),
 * después las que ya pasaron (la más reciente primero). Hasta `max`; `total` = todas las del día.
 * `vista`: 'en-curso' | 'proxima' | 'sin-cobrar' | 'atendida' | 'no-vino'.
 */
export function citasDelDia(citas, ahora = new Date(), max = 6) {
  const vista = (c) => {
    if (c.estado === 'ATENDIDA') return 'atendida';
    if (c.estado === 'NO_VINO') return 'no-vino';
    if (new Date(c.fin) < ahora) return c.idVenta ? 'atendida' : 'sin-cobrar';
    return c.estado === 'EN_CURSO' ? 'en-curso' : 'proxima';
  };
  const lista = citas.filter((c) => c.estado !== 'CANCELADA').map((c) => ({
    idCita: c.idCita, inicio: c.inicio, vista: vista(c), cliente: `${c.cliente.nombre} ${c.cliente.apellido ?? ''}`.trim(),
    servicios: c.servicios.map((s) => s.nombreServicio).join(', '),
    estilistas: [...new Set(c.servicios.map((s) => s.empleado?.split(' ')[0]).filter(Boolean))].join(', '),
    sinEstilista: c.servicios.some((s) => s.idEmpleado === null),
  }));
  const porHacer = (c) => c.vista === 'en-curso' || c.vista === 'proxima';
  const orden = (a, b) => new Date(a.inicio) - new Date(b.inicio);
  return {
    citas: [...lista.filter(porHacer).sort(orden), ...lista.filter((c) => !porHacer(c)).sort((a, b) => orden(b, a))].slice(0, max),
    total: lista.length,
  };
}

/**
 * Lista de «Requiere atención», de lo más grave a lo menos. Cada dato puede faltar (no cargó, o el rol no lo lee): se salta.
 * @param {{dtes?, caja?, agenda?, productos?, mesAbierto?:{anio:number,mes:number}|null, partidasBorrador?:number, inventariosFisicos?:any[]}} d
 * @returns {{id:string, grave:boolean, titulo:string, detalle:string, enlace:string, accion:string}[]}
 */
export function avisos(d, rol, ahora = new Date()) {
  const lista = [];
  const actua = rol === 'ADMINISTRADOR' || rol === 'RECEPCIONISTA';
  const corrige = actua || rol === 'CONTADOR'; // en Facturación hace todo menos anular
  const hoy = fechaIso(ahora);

  for (const r of d.dtes?.rechazados ?? []) {
    const vencido = rechazoVencido(r, ahora);
    lista.push({
      id: `rechazo-${r.idDte}`, grave: true, titulo: `Hacienda rechazó ${r.tipoDte === '01' ? 'la factura' : 'el documento'} ${numeroCorto(r.numeroControl)}`,
      detalle: r.descripcionMsg ?? 'Sin motivo.', enlace: `facturacion.html?id=${r.idDte}`,
      accion: !corrige || (vencido && !seEmiteDeNuevo(r.tipoDte)) ? 'Ver documento' : vencido ? 'Emitir nuevo' : 'Corregir y reenviar',
    });
  }
  if (d.dtes?.hacienda && !d.dtes.hacienda.enLinea) {
    const c = d.dtes.contingencia;
    lista.push({
      id: 'hacienda', grave: true, titulo: 'Hacienda no responde',
      detalle: c ? punto(`${plural(c.documentos, 'documento espera', 'documentos esperan')} en contingencia desde las ${hora(c.inicio)}`) : 'Los documentos nuevos quedan en contingencia.',
      enlace: 'facturacion.html', accion: 'Ver facturación',
    });
  }
  if (d.caja?.caja && fechaIso(d.caja.caja.abiertaEn) < hoy) {
    lista.push({
      id: 'caja-anterior', grave: true, titulo: 'La caja de un día anterior sigue abierta',
      detalle: `Se abrió ${fechaCorta(d.caja.caja.abiertaEn)}. Ciérrela antes de seguir vendiendo.`, enlace: 'pos.html', accion: 'Ir a la caja',
    });
  }
  for (const c of d.caja?.porContar ?? []) {
    lista.push({ id: `por-contar-${c.idCaja}`, grave: false, ...textoPorContar(c), enlace: 'pos.html', accion: 'Contar efectivo' });
  }
  if (d.agenda) {
    const cobrar = citasPorCobrar(d.agenda.citas, ahora);
    if (cobrar.length) {
      lista.push({
        id: 'por-cobrar', grave: false, titulo: `${plural(cobrar.length, 'cita terminada sin cobrar', 'citas terminadas sin cobrar')}`,
        detalle: cobrar.slice(0, 2).map((c) => nombreCorto(c.cliente)).join(' y ') + (cobrar.length > 2 ? ` y ${cobrar.length - 2} más.` : '.'),
        enlace: 'agenda.html', accion: 'Ver agenda',
      });
    }
    const sin = citasSinEstilista(d.agenda.citas, ahora);
    if (sin.length) {
      const primera = [...sin].sort((a, b) => new Date(a.inicio) - new Date(b.inicio))[0];
      lista.push({
        id: 'sin-estilista', grave: false, titulo: plural(sin.length, 'cita sin estilista', 'citas sin estilista'),
        detalle: punto(`${nombreCorto(primera.cliente)} a las ${hora(primera.inicio)}${sin.length > 1 ? ` y ${sin.length - 1} más` : ''}`),
        enlace: 'agenda.html', accion: actua ? 'Asignar estilista' : 'Ver agenda',
      });
    }
  }
  const bajo = d.productos?.conteos?.['bajo-minimo'] ?? 0;
  if (bajo > 0) {
    const nombres = (d.productos.contenido ?? []).filter((p) => p.existencia === 0).map((p) => p.nombreProducto);
    lista.push({
      id: 'stock', grave: false, titulo: `${plural(bajo, 'producto bajo el mínimo', 'productos bajo el mínimo')}`,
      detalle: nombres.length ? `${nombres.slice(0, 2).join(' y ')} ${nombres.length === 1 ? 'agotado' : 'agotados'}${nombres.length > 2 ? ` y ${nombres.length - 2} más` : ''}.` : 'Ninguno está agotado todavía.',
      enlace: 'inventario.html?filtro=bajo-minimo', accion: 'Ver inventario',
    });
  }
  const m = d.mesAbierto;
  if (m && m.anio * 12 + m.mes < Number(hoy.slice(0, 4)) * 12 + Number(hoy.slice(5, 7))) {
    lista.push({
      id: 'mes-contable', grave: false, titulo: `Falta cerrar ${MESES[m.mes - 1]} de ${m.anio}`,
      detalle: 'El mes contable anterior sigue abierto.', enlace: 'contabilidad-parametros.html', accion: 'Ver períodos',
    });
  }
  if (d.partidasBorrador > 0) {
    lista.push({
      id: 'partidas', grave: false, titulo: plural(d.partidasBorrador, 'partida en borrador', 'partidas en borrador'),
      detalle: 'Aplíquelas o bórrelas antes de cerrar el mes.', enlace: 'partidas.html?estado=BORRADOR', accion: 'Ver partidas',
    });
  }
  const conteo = d.inventariosFisicos?.find((i) => i.estado === 'BORRADOR');
  if (conteo) {
    lista.push({
      id: 'inventario-fisico', grave: false, titulo: 'Hay un inventario físico sin cerrar',
      detalle: `Conteo con corte al ${fechaCorta(conteo.fechaCorte)}.`, enlace: 'inventario-fisico.html', accion: 'Ver conteo',
    });
  }
  return lista;
}
