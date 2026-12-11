/**
 * inicioController.js — Ligia Manzano Salón
 * Dashboard de inicio: qué pasa hoy en el salón y qué espera a alguien. Cada panel pide solo lo que el rol puede leer
 * y carga por su cuenta (skeleton → datos, o error con «Reintentar»; si la API responde 403 el panel se quita).
 * Los cálculos están en js/utils/inicio.js. Especificación: DISENO.md → "Dashboard en el proyecto".
 */
import '../utils/estilos.js'; // ancho de las barras (la CSP bloquea style="…")
import { montarLayout } from '../utils/layout.js';
import { icono } from '../utils/icons.js';
import { escapar, dinero, numero, plural, fechaIso, fechaCorta, iniciales, MESES } from '../utils/formato.js';
import { aviso } from '../utils/formulario.js';
import { alturas, variacion } from '../utils/reportesVentas.js';
import { hora, citasPorCobrar, estadoEstilistas, citasDelDia, avisos } from '../utils/inicio.js';
import { obtenerCajaActual } from '../services/ventasService.js';
import { obtenerAgenda } from '../services/agendaService.js';
import { obtenerReporteVentas } from '../services/reportesService.js';
import { listarDtes } from '../services/facturacionService.js';
import { listarProductos } from '../services/inventarioService.js';
import { listarCompras } from '../services/comprasService.js';
import { resumenF07 } from '../services/librosIvaService.js';
import { listarEjercicios, mesPorCerrar, listarPartidas } from '../services/contabilidadService.js';
import { listarInventariosFisicos } from '../services/inventarioFisicoService.js';

const sesion = montarLayout();
const $ = (id) => document.getElementById(id);

const HOY = fechaIso();
const HACE_7 = fechaIso(HOY, -7);
const MES = HOY.slice(0, 7);
const NOMBRE_MES = MESES[Number(HOY.slice(5, 7)) - 1];
const ENLACE = 'font-semibold underline decoration-borde-fuerte underline-offset-4 hover:decoration-current';
const ETIQUETA = 'inline-block rounded-full px-2 text-xs font-semibold';

/** 'sábado' → 'Sábado 12 de diciembre' */
function tituloDia() {
  const f = new Date(`${HOY}T00:00:00`);
  const dia = f.toLocaleDateString('es-SV', { weekday: 'long' });
  return `${dia[0].toUpperCase()}${dia.slice(1)} ${f.getDate()} de ${NOMBRE_MES}`;
}
const nombreDia = (iso) => new Date(`${iso}T00:00:00`).toLocaleDateString('es-SV', { weekday: 'long' });
/** '2026-11-01'..'2026-11-10' → '1 al 10 de noviembre' */
const rango = (desde, hasta) => `${Number(desde.slice(8))} al ${Number(hasta.slice(8))} de ${MESES[Number(hasta.slice(5, 7)) - 1]}`;

// --- Datos: cada fuente se pide una sola vez y la comparten los paneles ----------------------------------

const FUENTES = {
  caja: obtenerCajaActual,
  agenda: () => obtenerAgenda(HOY),
  repHoy: () => obtenerReporteVentas(HOY, HOY),
  rep7: () => obtenerReporteVentas(HACE_7, HACE_7),
  rep30: () => obtenerReporteVentas(fechaIso(HOY, -29), HOY),
  repMes: () => obtenerReporteVentas(`${MES}-01`, HOY),
  compras: () => listarCompras({ filtro: 'este-mes' }),
  f07: () => resumenF07(MES),
  dtes: () => listarDtes({ desde: HOY, hasta: HOY }),
  productos: () => listarProductos({ filtro: 'bajo-minimo' }),
  ejercicios: listarEjercicios,
  partidas: () => listarPartidas({ estado: 'BORRADOR' }),
  fisicos: listarInventariosFisicos,
};
const cache = new Map();
const fuente = (nombre) => {
  if (!cache.has(nombre)) cache.set(nombre, FUENTES[nombre]());
  return cache.get(nombre);
};

// --- Piezas de pantalla -----------------------------------------------------------------------------------

const cabecera = (id, titulo, nota, enlace) => `<div class="flex flex-wrap items-baseline gap-x-3 gap-y-1 px-6 pt-6 pb-4">
  <h2 id="t-${id}" class="text-xl font-semibold">${titulo}</h2>${nota ? `<span class="text-15 text-texto-secundario tabular-nums">${nota}</span>` : ''}
  ${enlace ? `<a class="ml-auto text-15 ${ENLACE}" href="${enlace[1]}">${enlace[0]}</a>` : ''}
</div>`;

const esqueleto = (p) => `<div class="animate-pulse p-6" aria-hidden="true"><div class="h-5 w-48 rounded bg-neutro-100"></div><div class="mt-4 ${p.alto} rounded bg-neutro-100"></div></div>`;

const errorPanel = (p, mensaje) => `${p.titulo ? cabecera(p.id, p.titulo) : ''}<div class="px-6 pb-6">
  ${aviso('aviso-error', 'alerta', mensaje)}<button type="button" class="btn btn-secundario mt-3" data-reintentar="${p.id}">Reintentar</button></div>`;

const flecha = (v, contra) => v === null
  ? ''
  : `<span class="font-semibold ${v < 0 ? 'text-estado-error' : 'text-estado-exito'}">${v < 0 ? '↓' : '↑'} ${numero(Math.abs(v))} %</span> ${contra}`;

function kpi(titulo, valor, detalle) {
  return `<div class="flex flex-col gap-1 bg-fondo-superficie p-4 @3xl:p-6">
    <dt class="text-15 text-texto-secundario">${titulo}</dt>
    <dd class="text-3xl font-semibold tabular-nums">${valor}</dd>
    <p class="text-sm text-texto-secundario tabular-nums">${detalle}</p>
  </div>`;
}
/** Los indicadores van en un solo panel: la rejilla con gap-px y fondo de borde dibuja las líneas entre columnas. */
const panelKpis = (celdas) => `<dl class="grid grid-cols-2 gap-px bg-borde-default @3xl:grid-cols-4">${celdas.join('')}</dl>`;

// --- Paneles ----------------------------------------------------------------------------------------------

const ROL = sesion?.usuario.rol;
const ACTUA = ROL === 'ADMINISTRADOR' || ROL === 'RECEPCIONISTA';
const VE_SALON = ACTUA || ROL === 'AUDITOR'; // agenda
// /api/cajas es solo de administradora y recepción: al auditor le responde 403 (Katherine, 10 dic)
const VE_CAJA = ACTUA;
const VE_REPORTES = ROL !== 'RECEPCIONISTA'; // reportes, contabilidad, libros de IVA, inventario físico

function pintarEncabezado(r) {
  let caja = '';
  if (r.caja?.error?.estado === 403) caja = '';
  else if (r.caja?.error) caja = `<span class="text-estado-error">No se pudo ver la caja.</span> <button type="button" class="${ENLACE}" data-reintentar="encabezado">Reintentar</button>`;
  else if (r.caja) {
    const c = r.caja.valor.caja;
    const vieja = c && fechaIso(c.abiertaEn) < HOY;
    caja = c
      ? `<span class="size-2 rounded-full ${vieja ? 'bg-rojo-600' : 'bg-exito-600'}"></span>Caja abierta desde ${vieja ? `${fechaCorta(c.abiertaEn)}, ` : 'las '}${hora(c.abiertaEn)} · efectivo esperado <b class="font-semibold text-texto-principal tabular-nums">${dinero(c.efectivoEsperado)}</b>`
      : '<span class="size-2 rounded-full bg-neutro-400"></span>Caja cerrada';
  }
  const acciones = ACTUA
    ? `<div class="flex gap-3"><a class="btn btn-secundario" href="agenda.html?nueva=1">${icono('agenda')}Nueva cita</a><a class="btn btn-primario" href="pos.html">${icono('mas')}Nueva venta</a></div>`
    : '';
  return `<div><h1 class="text-3xl font-semibold">${tituloDia()}</h1>${caja ? `<p class="mt-2 flex items-center gap-2 text-15 text-texto-secundario">${caja}</p>` : ''}</div>${acciones}`;
}

function pintarKpisHoy(r) {
  const h = r.repHoy.valor;
  const dia = nombreDia(HACE_7);
  const p = r.rep7.valor;
  const contra = (valor, antes, fmt) => {
    const v = p ? variacion(valor, antes) : null;
    return v === null ? `Sin ${p ? 'ventas' : 'datos'} el ${dia} pasado para comparar` : flecha(v, `vs. el ${dia} pasado (${fmt(antes)})`);
  };
  const servicios = h.porPersona.reduce((s, x) => s + x.servicios, 0);
  const productos = h.porPersona.reduce((s, x) => s + x.productos, 0);
  return panelKpis([
    kpi('Ventas de hoy, hasta ahora', dinero(h.ventas), contra(h.ventas, p?.ventas, dinero)),
    kpi('Servicios realizados', numero(servicios), plural(h.numeroVentas, 'venta cobrada', 'ventas cobradas')),
    kpi('Productos vendidos', numero(productos), `${dinero(h.productos)} en productos`),
    kpi('Ticket promedio', dinero(h.ticketPromedio), contra(h.ticketPromedio, p?.ticketPromedio, dinero)),
  ]);
}

function pintarKpisCaja(r) {
  const c = r.caja.valor.caja;
  const citas = r.agenda.valor.citas.filter((x) => x.estado !== 'CANCELADA');
  const atendidas = citas.filter((x) => x.estado === 'ATENDIDA').length;
  const cobrar = citasPorCobrar(r.agenda.valor.citas).length;
  return panelKpis([
    kpi('Ventas de la caja', c ? dinero(c.totalVentas) : '—', c ? plural(c.ventas, 'venta', 'ventas') : 'Caja cerrada'),
    kpi('Efectivo esperado', c ? dinero(c.efectivoEsperado) : '—', c ? 'en la caja ahora' : `<a class="${ENLACE}" href="pos.html">Abrir caja</a>`),
    kpi('Citas de hoy', numero(citas.length), `${plural(atendidas, 'atendida', 'atendidas')} · ${plural(citas.length - atendidas, 'pendiente', 'pendientes')}`),
    kpi('Por cobrar', numero(cobrar), cobrar ? plural(cobrar, 'cita terminada', 'citas terminadas') : 'Nada pendiente'),
  ]);
}

/** «1 atendida · 5 sin cobrar · 1 no vino» (vacío si no hay citas). */
function resumenDia(citas, ahora) {
  const hoy = citas.filter((c) => c.estado !== 'CANCELADA');
  if (!hoy.length) return '';
  const atendidas = hoy.filter((c) => c.estado === 'ATENDIDA').length;
  const cobrar = citasPorCobrar(hoy, ahora).length;
  const novino = hoy.filter((c) => c.estado === 'NO_VINO').length;
  const partes = [plural(atendidas, 'atendida', 'atendidas'), cobrar ? `${numero(cobrar)} sin cobrar` : '', novino ? `${numero(novino)} no ${novino === 1 ? 'vino' : 'vinieron'}` : ''].filter(Boolean);
  return partes.join(' · ');
}

function pintarAhora(r) {
  const { horario, estilistas, citas } = r.agenda.valor;
  const ahora = new Date();
  const cab = cabecera('ahora', 'Ahora en el salón', hora(ahora), ['Ver agenda completa', 'agenda.html']);
  if (!horario.abierto) return `${cab}<p class="px-6 pb-6 text-texto-secundario">El salón está cerrado hoy.</p>`;
  const fila = (inicial, anillo, dato, lado) => `<li class="flex min-h-16 items-center gap-3 px-6 py-3">${inicial ? `<span class="ini size-9 border-2 ${anillo}">${escapar(inicial)}</span>` : ''}
    <span class="min-w-0 flex-1 leading-snug">${dato}</span>${lado ? `<span class="text-right text-sm whitespace-nowrap text-texto-secundario">${lado}</span>` : ''}</li>`;
  const dato = (b, sub) => `<b class="block truncate text-15 font-semibold">${escapar(b)}</b><span class="block truncate text-sm text-texto-secundario">${escapar(sub)}</span>`;
  const lista = (filas, vacio) => `<ul class="divide-y divide-borde-default pb-4">${filas.join('') || `<li class="px-6 py-3 text-texto-secundario">${vacio}</li>`}</ul>`;
  const est = estadoEstilistas(estilistas, citas, ahora).map((e) => e.ocupada
    ? fila(iniciales(e.nombre), 'border-accion-acento', dato(e.nombre, `Con ${e.con} · ${e.servicio}`), `Libre a las<b class="block text-15 font-semibold text-texto-principal">${hora(e.hasta)}</b>`)
    : fila(iniciales(e.nombre), 'border-exito-600', dato(e.nombre, e.proxima ? `Próxima cita a las ${hora(e.proxima)}` : 'Sin más citas hoy'), `<span class="${ETIQUETA} bg-estado-exito-fondo text-estado-exito">Libre</span>`));
  const dia = citasDelDia(citas, ahora);
  const marca = (c) => ({
    'en-curso': `<span class="${ETIQUETA} bg-rojo-50 text-rojo-700">En curso</span>`,
    'sin-cobrar': `<span class="${ETIQUETA} bg-estado-aviso-fondo text-estado-aviso">Sin cobrar</span>`,
    atendida: `<span class="${ETIQUETA} bg-neutro-100 text-texto-secundario">Atendida</span>`,
    'no-vino': `<span class="${ETIQUETA} bg-neutro-100 text-texto-secundario">No vino</span>`,
  }[c.vista] ?? (c.sinEstilista ? `<span class="${ETIQUETA} bg-estado-aviso-fondo text-estado-aviso">Sin estilista</span>` : ''));
  // Lo que ya pasó va más tenue: la vista va primero a lo que viene
  const pasada = (c) => c.vista !== 'en-curso' && c.vista !== 'proxima';
  const citasHoy = dia.citas.map((c) => fila(null, '',
    `<span class="flex items-center gap-3 ${pasada(c) ? 'text-texto-secundario' : ''}"><b class="w-[5.5rem] shrink-0 text-15 font-semibold whitespace-nowrap tabular-nums">${hora(c.inicio)}</b><span class="min-w-0">${dato(c.cliente, [c.servicios, c.estilistas].filter(Boolean).join(' · '))}</span></span>`,
    marca(c)));
  const resto = dia.total - dia.citas.length;
  const mas = resto > 0 ? `<p class="px-6 pb-4 text-sm"><a class="${ENLACE}" href="agenda.html">Ver ${plural(resto, 'cita más', 'citas más')} en la agenda</a></p>` : '';
  return `${cab}<div class="grid @lg:grid-cols-2 @lg:divide-x @lg:divide-borde-default">
    <div class="min-w-0"><h3 class="px-6 pb-2 text-sm font-semibold text-texto-secundario">Estilistas</h3>${lista(est, 'Nadie con horario hoy.')}</div>
    <div class="min-w-0"><h3 class="px-6 pb-2 text-sm font-semibold text-texto-secundario">Citas de hoy${dia.total ? ` <span class="font-normal tabular-nums">· ${resumenDia(citas, ahora)}</span>` : ''}</h3>${lista(citasHoy, 'Hoy no hay citas agendadas.')}${mas}</div>
  </div>`;
}

function pintarAtencion(r) {
  const v = (n) => r[n]?.valor;
  const lista = avisos({
    dtes: v('dtes'), caja: v('caja'), agenda: v('agenda'), productos: v('productos'),
    mesAbierto: v('ejercicios') ? mesPorCerrar(v('ejercicios')) : null,
    partidasBorrador: v('partidas')?.totalElementos ?? 0, inventariosFisicos: v('fisicos'),
  }, ROL);
  const sinRevisar = Object.values(r).some((x) => x.error && x.error.estado !== 403);
  // Los primeros 4 a la vista (van de lo más grave a lo menos); el resto con «Ver N más»
  const items = lista.map((a, i) => `<li class="flex gap-3 px-6 py-4" ${i >= AVISOS_VISIBLES ? 'data-aviso-extra hidden' : ''}>
    <span class="grid size-8 shrink-0 place-items-center rounded-full ${a.grave ? 'bg-estado-error-fondo text-estado-error' : 'bg-estado-aviso-fondo text-estado-aviso'}">${icono(a.grave ? 'alerta' : 'advertencia', 'size-[18px]')}</span>
    <div class="min-w-0"><h3 class="text-15 font-semibold leading-snug">${escapar(a.titulo)}</h3>
      <p class="mt-0.5 mb-2 text-sm text-texto-secundario">${escapar(a.detalle)}</p>
      <a class="text-15 ${a.grave ? 'text-rojo-600' : ''} ${ENLACE}" href="${a.enlace}">${a.accion}</a></div></li>`).join('');
  const extra = lista.length - AVISOS_VISIBLES;
  const verMas = extra > 0 ? `<div class="border-t border-borde-default px-6 py-3"><button type="button" class="text-15 ${ENLACE} cursor-pointer" data-accion="ver-avisos" data-texto="Ver ${plural(extra, 'aviso más', 'avisos más')}" aria-expanded="false">Ver ${plural(extra, 'aviso más', 'avisos más')}</button></div>` : '';
  const vacio = sinRevisar ? '' : `<div class="flex items-center gap-3 px-6 pb-6 text-estado-exito">${icono('exito', 'size-5 shrink-0')}<p>Todo en orden. No hay nada pendiente.</p></div>`;
  const falla = sinRevisar ? `<div class="px-6 pb-6">${aviso('aviso-error', 'alerta', 'No se pudo revisar todo.')}<button type="button" class="btn btn-secundario mt-3" data-reintentar="atencion">Reintentar</button></div>` : '';
  return `${cabecera('atencion', 'Requiere atención', lista.length || '')}${lista.length ? `<ul class="divide-y divide-borde-default">${items}</ul>${verMas}` : vacio}${falla}`;
}

/** Barras con CSS (como Reportes): la altura va en data-estilo; cada día también está en una tabla para lectores de pantalla. */
function pintarVentas(r) {
  const d = r.rep30.valor;
  const bruto = d.servicios + d.productos;
  const pct = (x) => (bruto > 0 ? Math.round((x / bruto) * 100) : 0);
  const dias = alturas(d.porDia);
  // Solo el día más alto lleva su monto encima: es la barra más alta, así que el texto no pisa a otra.
  // El de hoy va en la leyenda (encima de su barra, casi vacía, se montaba sobre la de ayer).
  const totalHoy = dias.find((x) => x.fecha === HOY)?.total ?? 0;
  const barras = dias.map((x, i) => {
    const hoy = x.fecha === HOY;
    const alto = x.abierto ? Math.max(x.pct, 1) : 2;
    return `<div class="relative flex h-full min-w-0 flex-1 items-end justify-center">
      ${x.maximo ? `<b class="absolute ${i >= dias.length - 2 ? 'right-0' : i < 2 ? 'left-0' : 'left-1/2 -translate-x-1/2'} text-xs font-semibold whitespace-nowrap tabular-nums" data-estilo="bottom:calc(${alto}% + 2px)">${dinero(x.total)}</b>` : ''}
      <div class="w-full rounded-t-sm ${hoy ? 'bg-rojo-600' : x.abierto ? 'bg-neutro-400' : 'bg-neutro-200'}" data-estilo="height:${alto}%"></div></div>`;
  }).join('');
  const rotulos = dias.map((x, i) => `<span class="min-w-0 flex-1 text-center text-xs tabular-nums ${x.fecha === HOY ? 'font-semibold text-rojo-600' : 'text-texto-secundario'} ${x.fecha !== HOY && (i % 7 || i > dias.length - 5) ? 'invisible' : ''}">${x.fecha === HOY ? 'Hoy' : fechaCorta(x.fecha).replace(' ', '&nbsp;')}</span>`).join('');
  const tabla = dias.map((x) => `<tr><td>${fechaCorta(x.fecha)}</td><td>${x.abierto ? dinero(x.total) : 'Cerrado'}</td></tr>`).join('');
  return `${cabecera('ventas', 'Ventas de los últimos 30 días', 'con IVA', ['Ver reportes', 'reportes.html'])}
  <div class="px-6 pb-6">
    <div class="mb-4 flex flex-wrap items-baseline gap-x-6 gap-y-1"><span class="text-2xl font-semibold tabular-nums">${dinero(d.ventas)}</span>
      <span class="text-sm text-texto-secundario">Servicios <b class="font-semibold text-texto-principal tabular-nums">${pct(d.servicios)} %</b></span>
      <span class="text-sm text-texto-secundario">Productos <b class="font-semibold text-texto-principal tabular-nums">${pct(d.productos)} %</b></span></div>
    <div class="flex h-48 gap-1 border-b border-borde-default pt-6" aria-hidden="true">${barras}</div>
    <div class="mt-1 flex gap-1" aria-hidden="true">${rotulos}</div>
    <div class="mt-3 flex flex-wrap gap-4 text-sm text-texto-secundario" aria-hidden="true">
      <span class="flex items-center gap-1.5"><i class="size-2.5 rounded-sm bg-neutro-200"></i>Día cerrado</span>
      <span class="flex items-center gap-1.5"><i class="size-2.5 rounded-sm bg-rojo-600"></i>Hoy, hasta ahora: <b class="font-semibold text-texto-principal tabular-nums">${dinero(totalHoy)}</b></span></div>
    <div class="sr-only"><table><caption>Ventas por día, con IVA</caption><thead><tr><th>Día</th><th>Total</th></tr></thead><tbody>${tabla}</tbody></table></div>
  </div>`;
}

function pintarMes(r) {
  const m = r.repMes.valor;
  const fila = (titulo, detalle, valor, enlace) => `<li class="flex items-center gap-3 px-6 py-3"><span class="min-w-0 flex-1 leading-snug"><b class="block text-15 font-semibold">${titulo}</b><span class="block text-sm text-texto-secundario">${detalle}</span></span>
    <span class="text-right font-semibold whitespace-nowrap tabular-nums">${valor}</span></li>`;
  // Compras e IVA son aparte de las ventas: si fallan muestran «No disponible» y, si el rol no los lee (403), no se muestran
  const compras = r.compras.error?.estado === 403 ? ''
    : fila('Compras', r.compras.error ? 'No disponible' : plural(r.compras.valor.mes.cantidad, 'compra', 'compras'), r.compras.error ? '—' : dinero(r.compras.valor.mes.total));
  const iva = (titulo, f) => (r.f07.error?.estado === 403 ? ''
    : fila(titulo, r.f07.error ? 'No disponible' : 'según los libros de IVA', r.f07.error ? '—' : dinero(f(r.f07.valor))));
  const cambio = flecha(variacion(m.ventas, m.comparacion.ventas), `vs. el ${rango(m.comparacion.desde, m.comparacion.hasta)}`) || `Sin ventas del ${rango(m.comparacion.desde, m.comparacion.hasta)} para comparar`;
  return `${cabecera('mes', 'El mes hasta hoy', NOMBRE_MES, ['Ver reportes', 'reportes.html'])}
  <ul class="divide-y divide-borde-default pb-2">
    ${fila('Ventas', cambio, dinero(m.ventas))}
    ${fila('Ganancia en productos', 'venta sin IVA − costo PEPS', dinero(m.gananciaProductos))}
    ${compras}
    ${iva('IVA débito', (f) => f.debitoCcf + f.debitoCf)}
    ${iva('IVA crédito fiscal', (f) => f.creditoFiscal)}
  </ul>
  ${r.f07.error?.estado === 403 ? '' : `<p class="px-6 pb-6 text-sm"><a class="${ENLACE}" href="libros-iva.html">Ver libros de IVA</a></p>`}`;
}

function pintarMasVendidos(r) {
  const m = r.repMes.valor;
  const ranking = (lista, unidad) => {
    const max = Math.max(0, ...lista.map((x) => x.monto));
    return `<ol class="flex flex-col gap-4 px-6 pb-6">${lista.map((x) => `<li class="grid grid-cols-[minmax(0,1fr)_56px_88px] items-center gap-x-4 gap-y-1.5 text-15">
      <span class="truncate">${escapar(x.nombre)}</span><span class="text-right text-sm text-texto-secundario tabular-nums">${numero(x.veces)}${unidad}</span><span class="text-right font-semibold tabular-nums">${dinero(x.monto)}</span>
      <span class="col-span-full h-1 rounded-full bg-neutro-100"><i class="block h-full rounded-full ${unidad ? 'bg-neutro-400' : 'bg-neutro-800'}" data-estilo="width:${max ? Math.round((x.monto / max) * 100) : 0}%"></i></span></li>`).join('') || '<li class="text-texto-secundario">Nada vendido todavía.</li>'}</ol>`;
  };
  return `${cabecera('mas', `Lo más vendido en ${NOMBRE_MES}`, 'por ingresos', ['Ver reportes', 'reportes.html'])}
  <div class="grid @2xl:grid-cols-2 @2xl:divide-x @2xl:divide-borde-default">
    <div><h3 class="px-6 pb-3 text-sm font-semibold text-texto-secundario">Servicios</h3>${ranking(m.masVendidos.servicios.slice(0, 5), '')}</div>
    <div><h3 class="px-6 pb-3 text-sm font-semibold text-texto-secundario">Productos</h3>${ranking(m.masVendidos.productos.slice(0, 5), ' u')}</div>
  </div>`;
}

/**
 * Cada panel: `fuentes` que pide, `requeridas` (si una falla, el panel muestra el error o se quita con 403),
 * `alto` del skeleton y `pintar(resultados)`. Sin `titulo` no lleva marco ni título (el encabezado).
 */
const PANELES = {
  encabezado: { id: 'encabezado', sinMarco: true, fuentes: VE_CAJA ? ['caja'] : [], requeridas: [], alto: 'h-12', pintar: pintarEncabezado },
  kpis: VE_REPORTES
    ? { id: 'kpis', sinCab: true, titulo: 'Indicadores de hoy', fuentes: ['repHoy', 'rep7'], requeridas: ['repHoy'], alto: 'h-24', pintar: pintarKpisHoy }
    : { id: 'kpis', sinCab: true, titulo: 'Indicadores de la caja', fuentes: ['caja', 'agenda'], requeridas: ['caja', 'agenda'], alto: 'h-24', pintar: pintarKpisCaja },
  ahora: { id: 'ahora', titulo: 'Ahora en el salón', fuentes: ['agenda'], requeridas: ['agenda'], alto: 'h-72', pintar: pintarAhora },
  atencion: {
    id: 'atencion', titulo: 'Requiere atención', requeridas: [], alto: 'h-48', pintar: pintarAtencion,
    fuentes: ['dtes', 'productos', ...(VE_CAJA ? ['caja'] : []), ...(VE_SALON ? ['agenda'] : []), ...(VE_REPORTES ? ['ejercicios', 'partidas', 'fisicos'] : [])],
  },
  ventas: { id: 'ventas', titulo: 'Ventas de los últimos 30 días', fuentes: ['rep30'], requeridas: ['rep30'], alto: 'h-72', pintar: pintarVentas },
  mes: { id: 'mes', titulo: 'El mes hasta hoy', fuentes: ['repMes', 'compras', 'f07'], requeridas: ['repMes'], alto: 'h-72', pintar: pintarMes },
  mas: { id: 'mas', titulo: 'Lo más vendido', fuentes: ['repMes'], requeridas: ['repMes'], alto: 'h-56', pintar: pintarMasVendidos },
};

// items-start: cada panel mide lo que su contenido; ninguno se estira hasta la altura del vecino
const AVISOS_VISIBLES = 4;
const DOS_TERCIOS = 'grid items-start gap-6 @4xl:grid-cols-[minmax(0,1fr)_360px]';
/** Filas de la pantalla según el rol (DISENO.md → "Qué ve cada rol"). */
/** [[a, b, c], [x, y]] → [a, x, b, y, c]: el orden de lectura en una sola columna */
function intercalar(columnas) {
  return Array.from({ length: Math.max(...columnas.map((c) => c.length)) }, (_, i) => columnas.map((c) => c[i])).flat().filter(Boolean);
}
// Clases literales para que Tailwind las genere
const ORDEN = ['order-1', 'order-2', 'order-3', 'order-4', 'order-5', 'order-6'];

const FILAS = [
  { clase: 'flex flex-wrap items-center justify-between gap-4', paneles: ['encabezado'] },
  { clase: '', paneles: ['kpis'] },
  // Por columnas, no por filas: «Requiere atención» puede ser largo y, en filas, dejaba un hueco a su lado.
  // Cada columna apila sus paneles; en pantalla angosta se intercalan (salón, avisos, ventas, mes, …).
  { clase: DOS_TERCIOS, columnas: [
    [VE_SALON && 'ahora', VE_REPORTES && 'ventas', VE_REPORTES && 'mas'].filter(Boolean),
    ['atencion', VE_REPORTES && 'mes'].filter(Boolean),
  ] },
].map((f) => ({ ...f, paneles: f.paneles ?? intercalar(f.columnas) }));

async function cargarPanel(p, reintento = false) {
  const el = $(`p-${p.id}`);
  if (!el) return;
  if (reintento) for (const n of p.fuentes) cache.delete(n);
  el.innerHTML = esqueleto(p);
  el.setAttribute('aria-busy', 'true');
  const res = await Promise.allSettled(p.fuentes.map(fuente));
  const r = Object.fromEntries(p.fuentes.map((n, i) => [n, res[i].status === 'fulfilled' ? { valor: res[i].value } : { error: res[i].reason }]));
  el.removeAttribute('aria-busy');
  const fallas = p.requeridas.map((n) => r[n].error).filter(Boolean);
  if (fallas.length && fallas.every((e) => e.estado === 403)) { el.remove(); return; }
  if (fallas.length) { el.innerHTML = errorPanel(p, fallas.find((e) => e.estado !== 403).message); return; }
  if (!p.sinMarco && !p.requeridas.length && Object.values(r).every((x) => x.error?.estado === 403)) { el.remove(); return; }
  el.innerHTML = p.pintar(r);
}

function iniciar() {
  const raiz = $('inicio');
  const panel = (id, orden = '') => {
    const p = PANELES[id];
    return `<${p.sinMarco ? 'div' : 'section'} id="p-${id}" class="min-w-0 ${orden} ${p.sinMarco ? 'contents' : 'tarjeta @container overflow-hidden rounded-grande'}" ${p.titulo ? (p.sinCab ? `aria-label="${p.titulo}"` : `aria-labelledby="t-${id}"`) : ''}></${p.sinMarco ? 'div' : 'section'}>`;
  };
  // Columnas: en angosto son `contents` (los paneles quedan sueltos en la cuadrícula y los ordena `order-*`);
  // en ancho, cada una es su propia pila. Si una columna se vacía (403), la otra toma todo el ancho.
  const columna = (ids, f) => `<div class="contents @4xl:grid @4xl:content-start @4xl:gap-6 @4xl:empty:hidden">${ids.map((id) => panel(id, ORDEN[f.paneles.indexOf(id)])).join('')}</div>`;
  raiz.innerHTML = FILAS.filter((f) => f.paneles.length).map((f) => f.columnas
    ? `<div class="${f.clase} @4xl:has-[>:empty]:grid-cols-1">${f.columnas.filter((c) => c.length).map((c) => columna(c, f)).join('')}</div>`
    : `<div class="${f.clase} empty:hidden [&>:only-child]:col-span-full">${f.paneles.map((id) => panel(id)).join('')}</div>`).join('');
  raiz.addEventListener('click', (e) => {
    const id = e.target.closest('[data-reintentar]')?.dataset.reintentar;
    if (id) cargarPanel(PANELES[id], true);
    const ver = e.target.closest('[data-accion="ver-avisos"]');
    if (ver) {
      const abrir = ver.getAttribute('aria-expanded') !== 'true';
      for (const li of raiz.querySelectorAll('[data-aviso-extra]')) li.hidden = !abrir;
      ver.setAttribute('aria-expanded', String(abrir));
      ver.textContent = abrir ? 'Ver menos' : ver.dataset.texto;
    }
  });
  for (const f of FILAS) for (const id of f.paneles) cargarPanel(PANELES[id]);
}

if (sesion) iniciar();
