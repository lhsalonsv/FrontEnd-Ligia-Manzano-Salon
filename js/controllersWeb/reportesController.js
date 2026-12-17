/**
 * reportesController.js — Ligia Manzano Salón
 * Pantalla Reportes: Resumen de ventas del mes (cifras, ventas por día, formas de pago, por persona, lo más vendido)
 * y "Para el contador" (atajos a los libros y reportes de impuestos, inventario y contabilidad).
 *
 * URL: reportes.html?vista=resumen|contador&mes=2026-11
 */
import '../utils/estilos.js'; // alto de las barras (la CSP bloquea style="…")
import { PLANILLA_LISTA } from '../config.js';
import { montarLayout } from '../utils/layout.js';
import { icono } from '../utils/icons.js';
import { escapar, dinero, numero, MESES, fechaCorta, fechaIso, iniciales, lineasNegocio } from '../utils/formato.js';
import { aviso } from '../utils/formulario.js';
import { crearXlsx, descargar } from '../utils/xlsx.js';
import { fechaDMY } from '../utils/hojas.js';
import { obtenerReporteVentas } from '../services/reportesService.js';
import { alturas, porcentajes, variacion, rangoMes, filasExcel } from '../utils/reportesVentas.js';

const sesion = montarLayout({ accion: { id: 'btn-exportar', texto: 'Exportar', icono: 'descargar' } });
const $ = (id) => document.getElementById(id);

/** Quién entra (la API también responde 403). */
const ROLES = ['ADMINISTRADOR', 'CONTADOR', 'AUDITOR'];
const HOY = fechaIso();
const MES_ACTUAL = HOY.slice(0, 7);

const estado = { vista: 'resumen', mes: MES_ACTUAL, tab: 'servicios', datos: null, peticion: 0 };

const dia = (iso) => Number(iso.slice(8, 10));
const nombreMes = (iso) => MESES[Number(iso.slice(5, 7)) - 1];
/** '1 al 12 de noviembre' */
const rango = (desde, hasta) => (desde === hasta ? `${dia(desde)} de ${nombreMes(hasta)}` : `${dia(desde)} al ${dia(hasta)} de ${nombreMes(hasta)}`);
/** "el 1 de noviembre" o "del 1 al 15 de noviembre". */
const elRango = (desde, hasta) => `${desde === hasta ? 'el' : 'del'} ${rango(desde, hasta)}`;
const porciento = (parte, total) => (total > 0 ? Math.round((parte / total) * 100) : 0);

// --- Resumen -----------------------------------------------------------------

function kpi(titulo, monto, detalle) {
  return `<div class="tarjeta rounded-grande px-4 py-3">
    <p class="text-13 text-texto-secundario">${titulo}</p>
    <p class="text-xl font-semibold tabular-nums">${monto}</p>
    <p class="text-13 text-texto-secundario">${detalle}</p>
  </div>`;
}

function htmlKpis(r) {
  const v = variacion(r.ventas, r.comparacion.ventas);
  const contra = `vs. ${rango(r.comparacion.desde, r.comparacion.hasta)}`;
  const cambio = v === null
    ? `No hubo ventas ${elRango(r.comparacion.desde, r.comparacion.hasta)} para comparar`
    : `<span class="font-semibold ${v < 0 ? 'text-estado-error' : 'text-estado-exito'}">${v < 0 ? '↓' : '↑'} ${numero(Math.abs(v))} %</span> ${contra}`;
  const reembolsos = r.reembolsos > 0 ? `<br>Descontados ${dinero(r.reembolsos)} de reembolsos` : '';
  const bruto = r.servicios + r.productos;
  return `<div class="grid gap-3 @lg:grid-cols-3 @4xl:grid-cols-5">
    ${kpi('Ventas', dinero(r.ventas), cambio + reembolsos)}
    ${kpi('Servicios', dinero(r.servicios), `${porciento(r.servicios, bruto)} % de las ventas`)}
    ${kpi('Productos', dinero(r.productos), `${porciento(r.productos, bruto)} % de las ventas`)}
    ${kpi('Ganancia en productos', dinero(r.gananciaProductos), 'venta sin IVA − costo PEPS')}
    ${kpi('Ticket promedio', dinero(r.ticketPromedio), `(${numero(r.numeroVentas)} ${r.numeroVentas === 1 ? 'venta' : 'ventas'})`)}
  </div>`;
}

/** Barras con CSS: la altura va en data-estilo. Cada día también está en una tabla para lectores de pantalla. */
function htmlDias(r) {
  // El mes en curso llega hasta hoy: los días que faltan se dibujan vacíos, para que la gráfica tenga siempre el mes entero
  const fin = new Date(Date.UTC(Number(r.hasta.slice(0, 4)), Number(r.hasta.slice(5, 7)), 0)).getUTCDate();
  const faltan = Array.from({ length: fin - dia(r.hasta) }, (_, i) => ({ fecha: `${r.hasta.slice(0, 8)}${String(dia(r.hasta) + i + 1).padStart(2, '0')}`, total: 0, futuro: true }));
  const dias = [...alturas(r.porDia), ...faltan];
  const barras = dias.map((d, i) => {
    const hoy = d.fecha === HOY;
    const color = hoy ? 'bg-rojo-600' : d.abierto ? 'bg-neutro-400' : 'bg-neutro-200';
    if (d.futuro) return '<div class="min-w-0 flex-1"></div>';
    const alto = d.abierto ? Math.max(d.pct, 1) : 2;
    return `<div class="relative flex h-full min-w-0 flex-1 items-end justify-center">
      ${d.maximo || hoy ? `<b class="absolute ${i >= dias.length - 2 ? 'right-0' : i < 2 ? 'left-0' : 'left-1/2 -translate-x-1/2'} text-xs font-semibold whitespace-nowrap tabular-nums" data-estilo="bottom:calc(${alto}% + 2px)">${dinero(d.total)}</b>` : ''}
      <div class="w-full rounded-t-sm ${color}" data-estilo="height:${alto}%"></div>
    </div>`;
  }).join('');
  // En el celular no caben 31 números: quedan el 1, cada 5 y hoy
  const numeros = dias.map((d) => `<span class="min-w-0 flex-1 text-center text-xs tabular-nums ${d.fecha === HOY ? 'font-semibold text-rojo-600' : `text-texto-secundario ${dia(d.fecha) % 5 && dia(d.fecha) != 1 ? 'max-sm:invisible' : ''}`}">${dia(d.fecha)}</span>`).join('');
  const tabla = dias.filter((d) => !d.futuro).map((d) => `<tr><td>${fechaCorta(d.fecha)}</td><td>${d.abierto ? dinero(d.total) : 'Cerrado'}</td></tr>`).join('');
  return `<div class="tarjeta rounded-grande p-4">
    <div class="flex flex-wrap items-baseline justify-between gap-2"><h3 class="font-semibold">Ventas por día</h3><span class="text-13 text-texto-secundario">con IVA · los domingos está cerrado</span></div>
    <div class="mt-6 flex h-48 gap-1 border-b border-borde-default" aria-hidden="true">${barras}</div>
    <div class="mt-1 flex gap-1" aria-hidden="true">${numeros}</div>
    <div class="mt-3 flex flex-wrap gap-4 text-13 text-texto-secundario" aria-hidden="true">
      <span class="flex items-center gap-1.5"><i class="size-2.5 rounded-sm bg-neutro-200"></i>Día cerrado</span>
      <span class="flex items-center gap-1.5"><i class="size-2.5 rounded-sm bg-rojo-600"></i>Hoy, hasta ahora</span>
    </div>
    <div class="sr-only"><table><caption>Ventas por día, con IVA</caption><thead><tr><th>Día</th><th>Total</th></tr></thead><tbody>${tabla}</tbody></table></div>
  </div>`;
}

function htmlFormasPago(r) {
  const lista = porcentajes(r.formasPago).map((f) => `<li>
    <div class="flex justify-between gap-2 text-15"><b class="font-semibold">${escapar(f.nombre)}</b><span class="tabular-nums text-texto-secundario">${dinero(f.monto)} · ${numero(Math.round(f.pct))} %</span></div>
    <div class="mt-1 h-2 rounded-full bg-neutro-100"><div class="h-full rounded-full bg-neutro-900" data-estilo="width:${f.pct}%"></div></div>
  </li>`).join('');
  return `<div class="tarjeta rounded-grande p-4"><h3 class="font-semibold">Formas de pago</h3><ul class="mt-3 flex flex-col gap-3">${lista}</ul></div>`;
}

function htmlPersonas(r) {
  const filas = r.porPersona.map((p) => `<tr class="border-t border-neutro-100">
    <td class="py-2"><span class="flex items-center gap-2"><span class="ini">${escapar(iniciales(p.nombre))}</span>${escapar(p.nombre)}</span></td>
    <td class="py-2 text-right tabular-nums">${p.servicios ? numero(p.servicios) : '—'}</td>
    <td class="py-2 text-right tabular-nums">${p.servicios ? dinero(p.montoServicios) : '—'}</td>
    <td class="py-2 text-right tabular-nums">${p.productos ? `${numero(p.productos)} u` : '—'}</td>
  </tr>`).join('');
  return `<div class="tarjeta rounded-grande p-4">
    <div class="flex flex-wrap items-baseline justify-between gap-2"><h3 class="font-semibold">Por persona</h3><span class="text-13 text-texto-secundario">quién hizo o vendió</span></div>
    <table class="mt-2 w-full text-15 [&_td+td]:pl-3 [&_th+th]:pl-3"><thead class="text-13 text-texto-secundario"><tr>
      <th scope="col" class="py-1 text-left font-semibold">Persona</th><th scope="col" class="py-1 text-right font-semibold">Servicios</th>
      <th scope="col" class="py-1 text-right font-semibold">Monto</th><th scope="col" class="py-1 text-right font-semibold">Productos</th>
    </tr></thead><tbody>${filas}</tbody></table>
  </div>`;
}

function htmlTop(r) {
  const esServicios = estado.tab === 'servicios';
  const filas = r.masVendidos[estado.tab].slice(0, 5).map((x, i) => `<tr class="border-t border-neutro-100">
    <td class="w-6 py-2 text-texto-secundario tabular-nums">${i + 1}</td><td class="py-2">${escapar(x.nombre)}</td>
    <td class="py-2 text-right tabular-nums text-texto-secundario">${numero(x.veces)}</td><td class="py-2 text-right tabular-nums">${dinero(x.monto)}</td>
  </tr>`).join('');
  return `<div class="tarjeta rounded-grande p-4">
    <div class="flex flex-wrap items-center justify-between gap-2"><h3 class="font-semibold">Lo más vendido</h3>
      <div class="segmento" role="group" aria-label="Qué mostrar">
        <button type="button" data-tab="servicios" aria-pressed="${esServicios}">Servicios</button>
        <button type="button" data-tab="productos" aria-pressed="${!esServicios}">Productos</button>
      </div></div>
    <table class="mt-2 w-full text-15 [&_td+td]:pl-3 [&_th+th]:pl-3"><thead class="text-13 text-texto-secundario"><tr>
      <th scope="col" class="py-1"><span class="sr-only">Puesto</span></th><th scope="col" class="py-1 text-left font-semibold">${esServicios ? 'Servicio' : 'Producto'}</th>
      <th scope="col" class="py-1 text-right font-semibold">${esServicios ? 'Veces' : 'Unidades'}</th><th scope="col" class="py-1 text-right font-semibold">Monto</th>
    </tr></thead><tbody>${filas || '<tr><td colspan="4" class="py-4 text-center text-texto-secundario">Nada vendido en este período.</td></tr>'}</tbody></table>
  </div>`;
}

function pintarResumen() {
  const r = estado.datos;
  if (r.numeroVentas === 0) {
    $('contenido').innerHTML = `<div class="tarjeta rounded-grande px-4 py-10 text-center text-texto-secundario">No hay ventas del ${rango(r.desde, r.hasta)}.</div>`;
    return;
  }
  $('contenido').innerHTML = `<div class="flex flex-col gap-4">
    ${htmlKpis(r)}
    <div class="grid grid-cols-1 gap-4 @4xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">${htmlDias(r)}${htmlFormasPago(r)}</div>
    <div class="grid gap-4 @4xl:grid-cols-2">${htmlPersonas(r)}<div id="top">${htmlTop(r)}</div></div>
  </div>`;
}

// --- Para el contador --------------------------------------------------------

const SIN_PLANILLA = 'Disponible cuando se publique Comisiones y planilla';

function pintarContador() {
  const grupos = [
    ['Impuestos (IVA)', [['Libros de IVA', 'Ventas a consumidor final, a contribuyentes y compras, para el F-07', `libros-iva.html?periodo=${estado.mes}`]]],
    ['Inventario y control', [
      ['Registro de inventarios', 'Existencia y costo por lote (PEPS)', `registro-inventario.html?periodo=${estado.mes}`],
      ['Inventario físico', 'Conteo contra el sistema', 'inventario-fisico.html'],
      ['Anulaciones e invalidaciones', 'En Facturación, con el filtro «Anuladas», día por día', 'facturacion.html'],
    ]],
    ['Contabilidad', [['Reportes contables', 'Balance, estado de resultados y libros contables', 'reportes-contables.html']]],
    ['Personal', [
      ['Planilla quincenal', 'Salarios, comisiones, ISSS, AFP y renta', ...(PLANILLA_LISTA ? ['comisiones.html?vista=planilla'] : [null, SIN_PLANILLA])],
      ['Comisiones por persona', 'Detalle por servicio y producto', ...(PLANILLA_LISTA ? ['comisiones.html'] : [null, SIN_PLANILLA])],
    ]],
  ];
  const fila = ([titulo, detalle, href, motivo]) => {
    const interior = `<span class="min-w-0"><b class="block font-semibold">${titulo}</b><small class="block text-13 text-texto-secundario">${motivo ?? detalle}</small></span>`;
    return href
      ? `<a href="${href}" class="flex items-center justify-between gap-3 border-b border-neutro-100 px-4 py-3 hover:bg-fondo-sutil focus-visible:outline-2 focus-visible:outline-accion-foco">${interior}${icono('derecha')}</a>`
      : `<div class="flex items-center justify-between gap-3 border-b border-neutro-100 px-4 py-3 opacity-60" aria-disabled="true">${interior}</div>`;
  };
  $('contenido').innerHTML = `<div class="tarjeta overflow-hidden rounded-grande">${grupos.map(([g, filas]) =>
    `<h3 class="bg-fondo-sutil px-4 py-2 text-13 font-semibold text-texto-secundario">${g}</h3>${filas.map(fila).join('')}`).join('')}</div>`;
}

// --- Carga y eventos ---------------------------------------------------------

function pintarVista() {
  for (const b of $('vistas').querySelectorAll('[data-vista]')) b.setAttribute('aria-pressed', String(b.dataset.vista === estado.vista));
  const resumen = estado.vista === 'resumen';
  $('btn-exportar').classList.toggle('hidden', !resumen);
  $('btn-exportar').disabled = !estado.datos || estado.datos.numeroVentas === 0;
  $('periodo').textContent = resumen && estado.datos ? `comparado con el ${rango(estado.datos.comparacion.desde, estado.datos.comparacion.hasta)}` : '';
  history.replaceState(null, '', `${location.pathname}?vista=${estado.vista}&mes=${estado.mes}`);
  if (!resumen) pintarContador();
  else if (estado.datos) pintarResumen();
}

async function cargar() {
  const id = ++estado.peticion;
  $('mes').value = estado.mes;
  estado.datos = null;
  $('contenido').innerHTML = '<p class="px-1 py-10 text-center text-texto-secundario">Cargando…</p>';
  pintarVista();
  const { desde, hasta } = rangoMes(estado.mes);
  try {
    const datos = await obtenerReporteVentas(desde, hasta);
    if (id !== estado.peticion) return;
    estado.datos = datos;
    pintarVista();
  } catch (error) {
    if (id !== estado.peticion) return;
    if (estado.vista === 'resumen') $('contenido').innerHTML = aviso('aviso-error', 'alerta', error.message);
  }
}

function exportar() {
  const r = estado.datos;
  descargar(`reporte-ventas-${r.desde}_${r.hasta}.xlsx`, crearXlsx(filasExcel(r), { hoja: 'Ventas', anchos: [40, 18, 18, 18, 18],
    titulo: 'Reporte de ventas', subtitulo: [...lineasNegocio(), `Del ${fechaDMY(r.desde)} al ${fechaDMY(r.hasta)} · montos en dólares (US$)`],
    enteros: ['Número de ventas', 'N.º de servicios', 'N.º de productos', 'Veces', 'Unidades'] }));
}

if (sesion && !ROLES.includes(sesion.usuario.rol)) {
  $('principal').innerHTML = `<div class="p-4 sm:px-8 sm:py-6"><div class="aviso aviso-info max-w-xl">${icono('candado')}<p><b class="block font-semibold">Los reportes son de la administradora, la contadora y el auditor.</b>Si necesita un dato, pídaselo a la administradora.</p></div></div>`;
  $('btn-exportar')?.remove();
} else if (sesion) {
  const params = new URLSearchParams(location.search);
  if (params.get('vista') === 'contador') estado.vista = 'contador';
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(params.get('mes') ?? '') && params.get('mes') <= MES_ACTUAL) estado.mes = params.get('mes');
  $('mes').max = MES_ACTUAL;

  $('mes').addEventListener('change', (e) => {
    if (!e.target.value || e.target.value > MES_ACTUAL) return;
    estado.mes = e.target.value;
    cargar();
  });
  $('vistas').addEventListener('click', (e) => {
    const b = e.target.closest('[data-vista]');
    if (!b) return;
    estado.vista = b.dataset.vista;
    pintarVista();
  });
  $('contenido').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tab]');
    if (!b) return;
    estado.tab = b.dataset.tab;
    $('top').innerHTML = htmlTop(estado.datos);
    $('top').querySelector(`[data-tab="${estado.tab}"]`).focus();
  });
  $('btn-exportar').addEventListener('click', exportar);

  cargar();
}
