/**
 * promocionesController.js — Ligia Manzano Salón
 * Promociones, en dos vistas: el calendario (qué rige cada día y qué días cambia) y las plantillas (qué se descuenta y a qué).
 * Una plantilla se programa cuantas veces haga falta: el mismo 2x1 sirve en diciembre y en mayo.
 * Las reglas y los cálculos están en utils/promociones.js; el Punto de venta usa los mismos.
 *
 * URL: promociones.html?vista=calendario|plantillas
 */
import '../utils/estilos.js'; // lugar de los días y las barras (la CSP bloquea style="…")
import { montarLayout } from '../utils/layout.js';
import { icono } from '../utils/icons.js';
import { escapar, dinero, fechaIso, fechaCorta, fechaLarga, mesAnio, plural } from '../utils/formato.js';
import { campo, entrada, mostrarErrores } from '../utils/formulario.js';
import { crearPanel, htmlCabecera, htmlError, htmlExito } from '../utils/panel.js';
import { diaSemana } from '../utils/agenda.js';
import {
  DIAS, barrasSemana, cambios, cubre, descuentosDe, efectoPeps, estadoPromo, promosDelDia, revisarFechas, revisarPromocion, rige, semanaDe, textoFechas, textoTipo,
} from '../utils/promociones.js';
import { listarPromociones, guardarPromocion, cambiarActivoPromocion, guardarFechas, quitarFechas } from '../services/promocionesService.js';
import { listarServicios, listarEspecialidades } from '../services/serviciosService.js';
import { listarTodosProductos, listarMarcas, obtenerProducto } from '../services/inventarioService.js';

const ROLES = ['ADMINISTRADOR', 'RECEPCIONISTA'];
const usuario = montarLayout({ accion: { id: 'btn-nueva', texto: 'Nueva plantilla', icono: 'mas' } });
/** Con `sesion` en null no se carga nada; el aviso se pinta al final del archivo. */
const sesion = ROLES.includes(usuario?.usuario.rol) ? usuario : null;
if (usuario && !sesion) document.getElementById('btn-nueva')?.remove();

const $ = (id) => document.getElementById(id);
const panelEl = $('panel');
const HOY = fechaIso();
const SIN_CAMBIOS = 'Hay cambios sin guardar. ¿Salir sin guardar?';
const ENLACE = 'cursor-pointer text-sm font-semibold underline decoration-borde-fuerte underline-offset-2';

const ESTADOS = {
  VIGENTE: ['Vigente hoy', 'insignia-ok'], PROGRAMADA: ['Programada', 'insignia-apagada'], SIN_FECHAS: ['Sin fechas', 'insignia-aviso'],
  TERMINADA: ['Terminada', 'insignia-apagada'], INACTIVA: ['Inactiva', 'insignia-apagada'],
};
const TIPOS = [
  ['PORCENTAJE', 'Porcentaje', '20 % menos'], ['MONTO', 'Dólares menos', '$3.00 menos en cada uno'],
  ['PRECIO_ESPECIAL', 'Precio especial', 'De $7.00 a $5.00'], ['LLEVA_PAGA', 'Lleva y paga', '2x1, 3x2'],
];
const ALCANCES = [['PRODUCTO', 'Productos'], ['MARCA', 'Marcas'], ['SERVICIO', 'Servicios'], ['ESPECIALIDAD', 'Especialidades']];
const deServicios = (alcance) => alcance === 'SERVICIO' || alcance === 'ESPECIALIDAD';

const estado = {
  vista: new URLSearchParams(location.search).get('vista') === 'plantillas' ? 'plantillas' : 'calendario',
  mes: HOY.slice(0, 7), dia: HOY, filtro: 'todas', idPromocion: null, sucio: false,
  promos: [], articulos: [], marcas: [], especialidades: [], ivaPct: 13,
};

const panel = crearPanel({
  panel: panelEl,
  fondo: $('fondo-panel'),
  vacio: `${icono('promociones', 'mx-auto mb-3 size-8 text-texto-deshabilitado')}<p>Elija un día o una plantilla para ver su detalle.</p>`,
  alCerrar: () => {
    if (!sePuedeSalir()) return false;
    estado.sucio = false;
    estado.idPromocion = null;
    if (estado.vista === 'plantillas') pintarPlantillas();
    return true;
  },
});

const sePuedeSalir = () => !estado.sucio || confirm(SIN_CAMBIOS);
const sinAcentos = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const promoDe = (id) => estado.promos.find((p) => p.idPromocion === Number(id));
const articulosDe = (p) => estado.articulos.filter((a) => cubre(p, a));
const insignia = (p) => { const [texto, clase] = ESTADOS[estadoPromo(p, HOY)]; return `<span class="insignia ${clase}">${texto}</span>`; };

/** Las opciones de cada alcance: [{ id, nombre, precio? }]. */
function opcionesDe(alcance) {
  if (alcance === 'MARCA') return estado.marcas.map((m) => ({ id: m.idMarca, nombre: m.nombreMarca }));
  if (alcance === 'ESPECIALIDAD') return estado.especialidades.map((e) => ({ id: e.idEspecialidad, nombre: e.nombreEspecialidad }));
  return estado.articulos.filter((a) => (alcance === 'SERVICIO' ? a.idServicio : a.idProducto)).map((a) => ({ id: a.idServicio ?? a.idProducto, nombre: a.nombre, precio: a.precio }));
}

/** 'Marca Aurora Pro' · 'Corte niña' · '4 servicios' */
function textoAlcance(p) {
  const nombres = opcionesDe(p.alcance).filter((o) => p.ids.includes(o.id)).map((o) => o.nombre);
  const [uno, varios] = { PRODUCTO: ['producto', 'productos'], MARCA: ['marca', 'marcas'], SERVICIO: ['servicio', 'servicios'], ESPECIALIDAD: ['especialidad', 'especialidades'] }[p.alcance];
  if (nombres.length > 2 || !nombres.length) return plural(p.ids.length, uno, varios);
  return `${p.alcance === 'MARCA' ? 'Marca ' : p.alcance === 'ESPECIALIDAD' ? 'Todo ' : ''}${nombres.join(' y ')}`;
}

// --- Datos -------------------------------------------------------------------

async function cargar() {
  const [promos, { servicios, ivaPct }, especialidades, productos, marcas] = await Promise.all([
    listarPromociones(), listarServicios(), listarEspecialidades(), listarTodosProductos(), listarMarcas(),
  ]);
  const orden = (a, b) => a.nombre.localeCompare(b.nombre, 'es');
  Object.assign(estado, {
    promos, especialidades, marcas, ivaPct: ivaPct ?? 13,
    articulos: [
      ...servicios.filter((s) => s.activo).map((s) => ({ idServicio: s.idServicio, idEspecialidad: s.idEspecialidad, nombre: s.nombreServicio, precio: s.precio, desde: s.precioDesde })).sort(orden),
      ...productos.map((p) => ({ idProducto: p.idProducto, idMarca: p.idMarca, nombre: p.nombreProducto, precio: p.precioVenta })).sort(orden),
    ],
  });
}

/** Cambia una promoción en la lista con lo que respondió la API y repinta la vista. */
function reemplazar(promo) {
  const i = estado.promos.findIndex((p) => p.idPromocion === promo.idPromocion);
  if (i < 0) estado.promos.push(promo); else estado.promos[i] = promo;
  estado.sucio = false;
  pintarVista();
}

// --- Artículos con su precio -------------------------------------------------

/** El precio con la promoción; en un 2x1 el precio de la unidad no cambia: cambia cuántas se pagan. */
function htmlPrecio(p, a) {
  const desde = a.desde ? '<span class="text-13 font-normal text-texto-secundario">desde </span>' : '';
  if (p.tipo === 'LLEVA_PAGA') return `<span>${desde}${dinero(a.precio)}</span> <b class="font-semibold">${textoTipo(p)}</b>`;
  const [baja] = descuentosDe(p, [{ precioUnitario: a.precio, cantidad: 1 }]);
  if (!baja) return `<span>${desde}${dinero(a.precio)}</span> <span class="text-13 text-estado-aviso">no baja</span>`;
  return `<s class="text-texto-secundario"><span class="sr-only">Antes </span>${dinero(a.precio)}</s> <b class="font-semibold">${desde}${dinero(a.precio - baja)}</b>`;
}

const htmlArticulo = (p, a) => `<li class="flex items-baseline justify-between gap-3 border-b border-neutro-100 py-2 text-15 last:border-0"><span class="min-w-0">${escapar(a.nombre)}</span><span class="shrink-0 tabular-nums">${htmlPrecio(p, a)}</span></li>`;

/** Una marca puede tener cientos de productos: se ven los primeros y el resto se despliega. */
function htmlArticulos(p, articulos, visibles) {
  if (!articulos.length) return '<p class="text-sm text-texto-secundario">Ningún artículo activo.</p>';
  const resto = articulos.slice(visibles);
  return `<ul>${articulos.slice(0, visibles).map((a) => htmlArticulo(p, a)).join('')}</ul>
    ${resto.length ? `<details><summary class="${ENLACE} py-1">Ver ${resto.length} más</summary><ul>${resto.map((a) => htmlArticulo(p, a)).join('')}</ul></details>` : ''}`;
}

// --- Vista: calendario ---------------------------------------------------------

function pintarCalendario() {
  const [anio, mes] = estado.mes.split('-').map(Number);
  const primero = `${estado.mes}-01`;
  const ultimo = fechaIso(new Date(anio, mes, 0));
  const titulo = mesAnio(primero);
  $('controles').innerHTML = `
    <div class="flex items-center gap-1">
      <button type="button" class="selector-flecha" data-accion="mes" data-pasos="-1" aria-label="Mes anterior">${icono('izquierda')}</button>
      <h2 class="min-w-40 text-center text-lg first-letter:uppercase" aria-live="polite">${titulo}</h2>
      <button type="button" class="selector-flecha" data-accion="mes" data-pasos="1" aria-label="Mes siguiente">${icono('derecha')}</button>
    </div>
    <button type="button" class="btn btn-secundario h-9 px-3 text-sm" data-accion="hoy" aria-pressed="${estado.dia === HOY && estado.mes === HOY.slice(0, 7)}">Hoy</button>
    <p class="ml-auto flex flex-wrap gap-x-4 gap-y-1 text-sm text-texto-secundario"><span class="inline-flex items-center gap-1.5"><i class="promo-servicio size-3 rounded-sm" aria-hidden="true"></i>Servicios</span><span class="inline-flex items-center gap-1.5"><i class="promo-producto size-3 rounded-sm" aria-hidden="true"></i>Productos</span></p>`;

  const semanas = [];
  for (let lunes = semanaDe(primero).desde; lunes <= ultimo; lunes = fechaIso(lunes, 7)) semanas.push(Array.from({ length: 7 }, (_, i) => fechaIso(lunes, i)));
  $('contenido').innerHTML = `
    <div class="flex flex-col gap-4">
      <div class="tarjeta overflow-hidden rounded-grande" data-ayuda="calendario">
        <div class="grid h-9 grid-cols-7 items-center border-b border-borde-default bg-fondo-sutil text-center text-13 font-semibold text-texto-secundario" aria-hidden="true">${DIAS.map((d) => `<span class="first-letter:uppercase">${d.slice(0, 3)}</span>`).join('')}</div>
        ${semanas.map((s) => htmlSemana(s)).join('')}
      </div>
      ${htmlCambios()}
    </div>`;
}

const CARRILES = 3;
function htmlSemana(fechas) {
  const barras = barrasSemana(estado.promos, fechas);
  return `<div class="semana">
    ${fechas.map((f, i) => {
    const suyas = promosDelDia(estado.promos, f);
    const ocultas = barras.filter((b) => b.carril >= CARRILES && b.columna <= i + 1 && i + 1 < b.columna + b.largo).length;
    return `<button type="button" class="semana-dia ${f.startsWith(estado.mes) ? '' : 'es-de-otro-mes'}" data-estilo="grid-column:${i + 1}" data-accion="dia" data-dia="${f}" aria-pressed="${f === estado.dia}" ${f === HOY ? 'aria-current="date"' : ''}
      aria-label="${DIAS[i]} ${fechaLarga(f)}: ${suyas.length ? escapar(suyas.map((p) => p.nombre).join(', ')) : 'sin promociones'}"><span class="semana-numero">${Number(f.slice(8))}</span>${ocultas ? `<span class="pt-0.5 text-13 font-semibold text-texto-secundario">+${ocultas}</span>` : ''}</button>`;
  }).join('')}
    ${barras.filter((b) => b.carril < CARRILES).map((b) => `<span class="promo-barra ${deServicios(b.promo.alcance) ? 'promo-servicio' : 'promo-producto'}" data-estilo="grid-column:${b.columna}/span ${b.largo};grid-row:${b.carril + 2}" aria-hidden="true">${escapar(b.promo.nombre)}</span>`).join('')}
  </div>`;
}

/** Los días que cambian: qué empieza y qué termina en las próximas dos semanas. */
function htmlCambios() {
  const lista = cambios(estado.promos, fechaIso(HOY, 1), 14);
  const nombres = (ps) => ps.map((p) => `<b class="font-semibold text-texto-principal">${escapar(p.nombre)}</b>`).join(', ');
  return `<section class="tarjeta rounded-grande px-5 py-4" aria-label="Próximos cambios">
    <h3 class="text-lg">Próximos cambios</h3>
    ${lista.length ? `<ul class="mt-1">${lista.slice(0, 6).map((c) => `
      <li><button type="button" class="grid w-full cursor-pointer grid-cols-[8.5rem_minmax(0,1fr)] gap-3 border-b border-neutro-100 py-2 text-left text-15 hover:bg-fondo-sutil" data-accion="dia" data-dia="${c.fecha}">
        <span class="font-semibold first-letter:uppercase">${c.fecha === fechaIso(HOY, 1) ? 'Mañana' : `${DIAS[diaSemana(c.fecha) - 1]} ${fechaCorta(c.fecha)}`}</span>
        <span class="text-texto-secundario">${[c.empiezan.length ? `Empieza ${nombres(c.empiezan)}` : '', c.terminan.length ? `Ya no rige ${nombres(c.terminan)}` : ''].filter(Boolean).join(' · ')}</span>
      </button></li>`).join('')}</ul>` : '<p class="mt-1 text-15 text-texto-secundario">En las próximas dos semanas no cambia ninguna promoción.</p>'}
  </section>`;
}

/** Panel del día: cada promoción que rige con el precio de cada artículo ese día. */
function mostrarDia(fecha, origen = null) {
  estado.dia = fecha;
  estado.idPromocion = null;
  estado.sucio = false;
  if (!fecha.startsWith(estado.mes)) estado.mes = fecha.slice(0, 7);
  pintarCalendario();
  const promos = promosDelDia(estado.promos, fecha);
  const dia = DIAS[diaSemana(fecha) - 1];
  panelEl.setAttribute('aria-label', 'Promociones del día');
  panelEl.innerHTML = `
    ${htmlCabecera(`${dia[0].toUpperCase()}${dia.slice(1)} ${fechaLarga(fecha)}`, `${fecha === HOY ? 'Hoy · ' : ''}${promos.length ? plural(promos.length, 'promoción vigente', 'promociones vigentes') : 'Sin promociones: se cobra el precio normal'}`)}
    <div class="flex flex-col gap-6 px-6 pb-6">
      ${promos.map((p) => `<section>
        <div class="flex items-baseline justify-between gap-3"><h3 class="text-base">${escapar(p.nombre)}</h3><button type="button" class="${ENLACE} shrink-0" data-accion="ver" data-id="${p.idPromocion}">Ver plantilla</button></div>
        <p class="text-sm text-texto-secundario">${escapar(textoAlcance(p))} · ${textoTipo(p)} · ${escapar(textoFechas(p.fechas.find((f) => rige(f, fecha))).toLowerCase())}</p>
        <div class="mt-1">${htmlArticulos(p, articulosDe(p), 6)}</div>
      </section>`).join('')}
      ${promos.length > 1 ? '<p class="text-13 text-texto-secundario">Si un artículo tiene varias, en el punto de venta se aplica la que más le baja. No se suman.</p>' : ''}
      ${promos.length ? '' : '<button type="button" class="btn btn-secundario" data-accion="ir-plantillas">Programar una plantilla</button>'}
    </div>`;
  if (origen) { panel.abrir(origen); panel.enfocarTitulo(); }
}

// --- Vista: plantillas -----------------------------------------------------------

const FILTROS = [['todas', 'Todas'], ['VIGENTE', 'Vigentes hoy'], ['PROGRAMADA', 'Programadas'], ['SIN_FECHAS', 'Sin fechas'], ['TERMINADA', 'Terminadas'], ['INACTIVA', 'Inactivas']];
const enFiltro = (p, filtro) => (filtro === 'todas' ? p.activo : estadoPromo(p, HOY) === filtro);

function pintarPlantillas() {
  $('controles').innerHTML = '<p class="text-sm text-texto-secundario">Una plantilla se puede programar las veces que haga falta.</p>';
  const visibles = estado.promos.filter((p) => enFiltro(p, estado.filtro)).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
  $('contenido').innerHTML = `
    <div class="flex flex-col gap-3">
      <div class="filtros" role="group" aria-label="Filtrar por estado">${FILTROS.map(([clave, texto]) => {
    const n = estado.promos.filter((p) => enFiltro(p, clave)).length;
    return n || clave === 'todas' || clave === estado.filtro ? `<button type="button" class="filtro" data-accion="filtro" data-filtro="${clave}" aria-pressed="${estado.filtro === clave}">${texto} <span>${n}</span></button>` : '';
  }).join('')}</div>
      <div class="tarjeta overflow-hidden rounded-grande">
        <div class="fila-promo h-9 border-b border-borde-default bg-fondo-sutil text-13 font-semibold text-texto-secundario" aria-hidden="true"><span>Plantilla</span><span class="@max-2xl:hidden">Descuento</span><span class="@max-2xl:hidden">Cuándo</span><span class="text-right">Estado</span></div>
        ${visibles.map(htmlFila).join('') || `<p class="px-4 py-10 text-center text-texto-secundario">${estado.promos.length ? 'No hay plantillas aquí.' : 'Todavía no hay plantillas. Cree la primera con «Nueva plantilla».'}</p>`}
      </div>
    </div>`;
}

function htmlFila(p) {
  const cuando = p.fechas.length > 1 ? plural(p.fechas.length, 'programación', 'programaciones') : p.fechas.length ? textoFechas(p.fechas[0]) : 'Sin fechas';
  return `<button type="button" data-accion="ver" data-id="${p.idPromocion}" ${p.idPromocion === estado.idPromocion ? 'aria-current="true"' : ''}
    class="fila-promo min-h-14 w-full cursor-pointer border-b border-neutro-100 py-2 text-left text-15 tabular-nums last:border-0 hover:bg-fondo-sutil aria-[current=true]:bg-fondo-sutil aria-[current=true]:shadow-[inset_3px_0_0_var(--color-neutro-900)]">
    <span class="min-w-0"><b class="block truncate font-semibold">${escapar(p.nombre)}</b><small class="block truncate text-sm text-texto-secundario">${escapar(textoAlcance(p))}<span class="@2xl:hidden"> · ${textoTipo(p)} · ${escapar(cuando)}</span></small></span>
    <span class="font-semibold @max-2xl:hidden">${textoTipo(p)}</span>
    <span class="text-sm text-texto-secundario @max-2xl:hidden">${escapar(cuando)}</span>
    <span class="text-right">${insignia(p)}</span>
  </button>`;
}

// --- Detalle de una plantilla ------------------------------------------------------

function mostrarDetalle(id, { aviso = '', origen = null } = {}) {
  const p = promoDe(id);
  estado.idPromocion = p.idPromocion;
  estado.sucio = false;
  if (estado.vista === 'plantillas') pintarPlantillas();
  const articulos = articulosDe(p);
  const productos = articulos.filter((a) => a.idProducto);
  panelEl.setAttribute('aria-label', 'Detalle de la promoción');
  panelEl.innerHTML = `
    ${htmlCabecera(p.nombre, `<b class="font-semibold text-texto-principal">${textoTipo(p)}</b> · ${escapar(textoAlcance(p))}`, { antes: `<div class="mb-2">${insignia(p)}</div>` })}
    ${aviso ? htmlExito(aviso) : ''}
    <div class="panel-seccion">
      <h3 class="panel-titulo">Cuándo rige</h3>
      ${p.fechas.length ? `<ul>${p.fechas.map((f) => `<li class="flex items-baseline gap-3 border-b border-neutro-100 py-2 text-15 last:border-0"><span class="min-w-0 flex-1">${escapar(textoFechas(f))}</span>
        <button type="button" class="${ENLACE}" data-accion="fechas" data-id-fecha="${f.idFecha}">Cambiar</button>
        <button type="button" class="${ENLACE}" data-accion="quitar-fechas" data-id-fecha="${f.idFecha}">Quitar</button></li>`).join('')}</ul>` : '<p class="text-15 text-texto-secundario">Todavía no tiene fechas, así que no se aplica ningún día.</p>'}
      <p id="error-fechas" class="campo-error hidden" role="alert"></p>
      ${p.activo ? `<button type="button" class="btn ${p.fechas.length ? 'btn-secundario' : 'btn-primario'} mt-3 w-full" data-accion="fechas">${p.fechas.length ? 'Agregar otras fechas' : 'Poner fechas'}</button>` : ''}
    </div>
    <div class="separa"></div>
    <div class="panel-seccion">
      <h3 class="panel-titulo">Precios con la promoción <span class="font-normal">con IVA</span></h3>
      ${htmlArticulos(p, articulos, 6)}
    </div>
    ${productos.length ? `<div class="separa"></div>
    <div class="panel-seccion" data-ayuda="efecto-en-el-peps">
      <h3 class="panel-titulo">Efecto en el inventario (PEPS)</h3>
      <label class="sr-only" for="f-peps">Producto</label>
      <div class="campo-caja h-10 min-h-0"><select id="f-peps">${productos.map((a) => `<option value="${a.idProducto}">${escapar(a.nombre)}</option>`).join('')}</select></div>
      <div id="peps" class="mt-3" aria-live="polite"></div>
    </div>` : ''}
    <div class="mt-auto flex flex-col gap-3 border-t border-borde-default px-6 pt-4 pb-6 max-xl:mt-6">
      <button type="button" class="btn btn-secundario" data-accion="editar">Editar plantilla</button>
      <div class="flex items-center justify-between gap-3 text-sm">
        <button type="button" data-accion="activo" class="cursor-pointer font-semibold underline underline-offset-2 ${p.activo ? 'text-estado-error decoration-rojo-200' : 'decoration-borde-fuerte'}">${p.activo ? 'Desactivar plantilla' : 'Activar plantilla'}</button>
        <span class="text-13 text-texto-secundario">${p.activo ? 'Deja de aplicarse desde ya' : 'Vuelve a aplicarse en sus fechas'}</span>
      </div>
    </div>`;
  if (origen) panel.abrir(origen);
  panel.enfocarTitulo(Boolean(aviso));
  if (productos.length) {
    $('f-peps').addEventListener('change', (e) => mostrarPeps(p, e.target.value));
    mostrarPeps(p, productos[0].idProducto);
  }
}

/** Qué lotes salen, cuánto costaron y qué queda, comparado con vender lo mismo sin promoción. */
async function mostrarPeps(p, idProducto) {
  $('peps').innerHTML = '<p class="text-sm text-texto-secundario">Calculando…</p>';
  let html;
  try {
    const producto = await obtenerProducto(idProducto);
    if (estado.idPromocion !== p.idPromocion || $('f-peps')?.value !== String(idProducto)) return; // eligió otro mientras cargaba
    html = htmlPeps(p, producto, efectoPeps(p, producto, estado.ivaPct));
  } catch (error) {
    html = `<p class="text-sm text-estado-error">${escapar(error.message)}</p>`;
  }
  if ($('peps')) $('peps').innerHTML = html;
}

function htmlPeps(p, producto, e) {
  if (!e) return `<p class="text-sm text-texto-secundario">${producto.existencia ? `Solo queda ${plural(producto.existencia, 'unidad', 'unidades')}: no alcanza para un ${textoTipo(p)}.` : 'Agotado: sin existencia no hay lotes que descontar.'}</p>`;
  const lotes = e.partes.map((x) => {
    const lote = producto.lotes.find((l) => l.idLote === x.idLote);
    return `<li>${plural(x.cantidad, 'unidad', 'unidades')} ${lote?.numeroCompra ? `de la compra ${escapar(lote.numeroCompra)}` : `del lote del ${fechaCorta(x.fechaIngreso)}`}, a ${dinero(x.costoUnitario)}</li>`;
  }).join('');
  const fila = (texto, clave, signo = '') => `<tr><th scope="row" class="py-1 text-left font-normal text-texto-secundario">${texto}</th><td class="py-1 text-right">${signo}${dinero(e.normal[clave] ?? e[clave])}</td><td class="py-1 text-right">${signo}${dinero(e.promo[clave] ?? e[clave])}</td></tr>`;
  const queda = (n) => `<td class="py-1.5 text-right font-semibold ${n < 0 ? 'text-estado-error' : ''}">${n < 0 ? '−' : ''}${dinero(Math.abs(n))}</td>`;
  return `<p class="text-15">Cada vez que se aplica ${e.cantidad === 1 ? 'sale' : 'salen'} <b class="font-semibold">${plural(e.cantidad, 'unidad', 'unidades')}</b> del inventario:</p>
    <ul class="mb-3 list-disc pl-5 text-sm text-texto-secundario">${lotes}</ul>
    <table class="w-full text-sm tabular-nums">
      <thead><tr class="border-b border-borde-default text-13 text-texto-secundario"><th class="py-1 text-left font-semibold">${e.cantidad === 1 ? 'Por unidad' : `Por ${e.cantidad} unidades`}</th><th class="py-1 text-right font-semibold">Normal</th><th class="py-1 text-right font-semibold">Promoción</th></tr></thead>
      <tbody>${fila('Se cobra', 'cobra')}${fila('Sin IVA', 'sinIva')}${fila('Costo PEPS', 'costo', '−')}${fila('Comisión', 'comision', '−')}
      <tr class="border-t border-borde-default"><th scope="row" class="py-1.5 text-left font-semibold">Queda</th>${queda(e.normal.queda)}${queda(e.promo.queda)}</tr></tbody>
    </table>
    ${e.promo.queda < 0 ? `<div class="aviso aviso-aviso mt-3">${icono('advertencia')}<p>Con esta promoción el salón pierde ${dinero(-e.promo.queda)} cada vez.</p></div>` : ''}`;
}

// --- Formulario de la plantilla ------------------------------------------------------

function mostrarFormulario(promo = null, origen = null) {
  const p = promo ?? { tipo: 'PORCENTAJE', alcance: 'SERVICIO', ids: [], lleva: 2, paga: 1 };
  estado.sucio = false;
  const elegidos = new Set(p.ids);
  panelEl.setAttribute('aria-label', promo ? 'Editar plantilla' : 'Nueva plantilla');
  panelEl.innerHTML = `
    ${htmlCabecera(promo ? `Editar ${p.nombre}` : 'Nueva plantilla', promo ? 'Los cambios valen desde la próxima venta' : 'Qué se descuenta. Las fechas se ponen después.')}
    <form id="form-promo" data-ayuda="crear-una-plantilla" class="flex flex-1 flex-col" novalidate>
      <div id="form-error" class="mb-4 hidden" role="alert"></div>
      <div class="flex flex-col gap-4 px-6">
        ${campo({ nombre: 'nombre', columna: 'nombre', etiqueta: 'Nombre', obligatorio: true, control: entrada('nombre', p.nombre, 'maxlength="80" autocomplete="off" placeholder="Ej.: Martes de tratamientos"') })}
        <fieldset data-campo="tipo"><legend class="campo-etiqueta">Tipo de descuento</legend>
          <div class="grid grid-cols-2 gap-2">${TIPOS.map(([v, texto, ejemplo]) => `<label class="opcion"><input type="radio" name="tipo" value="${v}" ${p.tipo === v ? 'checked' : ''}><span><b>${texto}</b><small>${ejemplo}</small></span></label>`).join('')}</div>
        </fieldset>
        <div id="caja-valor">${campo({ nombre: 'valor', columna: 'valor', etiqueta: '<span id="etiqueta-valor"></span>', obligatorio: true, control: `<span id="antes-valor" class="text-texto-secundario" aria-hidden="true">$</span>${entrada('valor', p.valor, 'type="number" inputmode="decimal" min="0" step="0.01" class="tabular-nums"')}<span id="despues-valor" class="text-texto-secundario" aria-hidden="true">%</span>` })}</div>
        <div id="caja-lleva" class="grid grid-cols-2 gap-3">
          ${campo({ nombre: 'lleva', columna: 'lleva', etiqueta: 'Lleva', obligatorio: true, control: entrada('lleva', p.lleva ?? 2, 'type="number" inputmode="numeric" min="2" max="12" step="1"') })}
          ${campo({ nombre: 'paga', columna: 'paga', etiqueta: 'Paga', obligatorio: true, control: entrada('paga', p.paga ?? 1, 'type="number" inputmode="numeric" min="1" max="11" step="1"') })}
          <p class="campo-ayuda col-span-2 -mt-2">Cuenta por artículo: dos del mismo producto o servicio, no uno de cada uno.</p>
        </div>
        <fieldset data-campo="alcance"><legend class="campo-etiqueta">A qué se aplica</legend>
          <div class="flex flex-wrap gap-2">${ALCANCES.map(([v, texto]) => `<label class="chip"><input type="radio" name="alcance" value="${v}" ${p.alcance === v ? 'checked' : ''}>${texto}</label>`).join('')}</div>
        </fieldset>
        <div>
          <label class="campo-caja h-10 min-h-0">${icono('buscar')}<span class="sr-only">Buscar en la lista</span><input id="buscar-articulo" type="search" autocomplete="off" placeholder="Buscar"></label>
          <ul id="opciones" class="mt-2 max-h-64 overflow-y-auto rounded-medio border border-borde-default" tabindex="-1"></ul>
          <p id="elegidos" class="campo-ayuda" aria-live="polite"></p>
          <p class="campo-error hidden" id="error-ids"></p>
        </div>
      </div>
      <div class="mt-auto grid grid-cols-2 gap-3 border-t border-borde-default px-6 pt-4 pb-6 max-xl:mt-6">
        <button type="button" class="btn btn-secundario" data-accion="cancelar">Cancelar</button>
        <button type="submit" class="btn btn-primario" id="btn-guardar">Guardar plantilla</button>
      </div>
    </form>`;
  const form = $('form-promo');
  const v = (n) => form.elements[n].value;
  const num = (n) => (v(n).trim() === '' ? null : Number(v(n)));
  const leer = () => {
    const nxm = v('tipo') === 'LLEVA_PAGA';
    return { nombre: v('nombre').trim().replace(/\s+/g, ' '), tipo: v('tipo'), valor: nxm ? null : num('valor'), lleva: nxm ? num('lleva') : null, paga: nxm ? num('paga') : null, alcance: v('alcance'), ids: [...elegidos] };
  };
  const pintarTipo = () => {
    const tipo = v('tipo');
    $('caja-valor').classList.toggle('hidden', tipo === 'LLEVA_PAGA');
    $('caja-lleva').classList.toggle('hidden', tipo !== 'LLEVA_PAGA');
    $('etiqueta-valor').textContent = { PORCENTAJE: 'Porcentaje', MONTO: 'Dólares menos por unidad, con IVA', PRECIO_ESPECIAL: 'Precio con la promoción, con IVA' }[tipo] ?? '';
    $('antes-valor').classList.toggle('hidden', tipo === 'PORCENTAJE');
    $('despues-valor').classList.toggle('hidden', tipo !== 'PORCENTAJE');
  };
  /** Lleva y Paga se avisan al salir del campo, sin esperar a guardar (y sin mover el foco, que mostrarErrores cambia). */
  const avisarLleva = () => {
    const { lleva, paga } = revisarPromocion(leer());
    const foco = document.activeElement;
    mostrarErrores(form, { ...(lleva && { lleva }), ...(paga && { paga }) });
    foco?.focus({ preventScroll: true });
  };
  /** Cada artículo elegido muestra cómo queda su precio, para ver el efecto antes de guardar. */
  const pintarOpciones = () => {
    const d = leer();
    const listo = !Object.keys(revisarPromocion({ ...d, nombre: 'x', ids: [1] })).length;
    const texto = sinAcentos($('buscar-articulo').value.trim());
    const todas = opcionesDe(d.alcance);
    const visibles = todas.filter((o) => sinAcentos(o.nombre).includes(texto)).sort((a, b) => elegidos.has(b.id) - elegidos.has(a.id));
    // Solo en productos y servicios, y sin búsqueda: «Todos» son los que hay hoy, no los que coinciden
    const conTodos = !texto && todas.length > 1 && ['PRODUCTO', 'SERVICIO'].includes(d.alcance);
    const marcados = todas.filter((o) => elegidos.has(o.id)).length;
    $('opciones').innerHTML = (conTodos ? `<li class="sticky top-0 border-b border-borde-default bg-fondo-sutil"><label class="flex min-h-10 cursor-pointer items-center gap-3 px-3 py-1.5 text-15 font-semibold">
      <input type="checkbox" value="todos" class="size-4 shrink-0 accent-neutro-900" ${marcados === todas.length ? 'checked' : ''}><span class="min-w-0 flex-1">Todos los ${d.alcance === 'PRODUCTO' ? 'productos' : 'servicios'}</span>
      <span class="shrink-0 text-sm font-normal text-texto-secundario tabular-nums">${todas.length}</span></label></li>` : '') + visibles.map((o) => `<li class="border-b border-neutro-100 last:border-0"><label class="flex min-h-10 cursor-pointer items-center gap-3 px-3 py-1.5 text-15 hover:bg-fondo-sutil">
      <input type="checkbox" value="${o.id}" class="size-4 shrink-0 accent-neutro-900" ${elegidos.has(o.id) ? 'checked' : ''}><span class="min-w-0 flex-1">${escapar(o.nombre)}</span>
      <span class="shrink-0 text-sm tabular-nums">${o.precio === undefined ? `<span class="text-texto-secundario">${plural(articulosDe({ alcance: d.alcance, ids: [o.id] }).length, 'artículo', 'artículos')}</span>` : elegidos.has(o.id) && listo ? htmlPrecio(d, o) : dinero(o.precio)}</span></label></li>`).join('')
      || '<li class="px-3 py-4 text-center text-sm text-texto-secundario">Nada coincide con su búsqueda.</li>';
    if (conTodos) $('opciones').querySelector('[value="todos"]').indeterminate = marcados > 0 && marcados < todas.length;
    $('elegidos').textContent = conTodos && marcados === todas.length ? `${plural(elegidos.size, 'elegido', 'elegidos')}. Lo que se agregue después al catálogo no entra solo.` : elegidos.size ? plural(elegidos.size, 'elegido', 'elegidos') : d.alcance === 'MARCA' ? 'Lo que se agregue después a la marca también entra.' : d.alcance === 'ESPECIALIDAD' ? 'Los servicios que se agreguen después también entran.' : '';
  };
  form.addEventListener('input', (e) => {
    if (e.target.id === 'buscar-articulo') return pintarOpciones();
    estado.sucio = true;
    if (['lleva', 'paga'].includes(e.target.name)) mostrarErrores(form, {}); else avisarLleva(); // al corregir, se quitan los avisos de antes
    if (e.target.type === 'checkbox') {
      const id = e.target.value;
      for (const x of id === 'todos' ? opcionesDe(v('alcance')).map((o) => o.id) : [Number(id)]) if (e.target.checked) elegidos.add(x); else elegidos.delete(x);
      const arriba = $('opciones').scrollTop;
      pintarOpciones();
      $('opciones').scrollTop = arriba;
      $('opciones').querySelector(`input[value="${id}"]`)?.focus({ preventScroll: true });
      return undefined;
    }
    if (e.target.name === 'alcance') { elegidos.clear(); $('buscar-articulo').value = ''; }
    if (e.target.name === 'tipo') pintarTipo();
    if (e.target.name !== 'nombre') pintarOpciones();
    return undefined;
  });
  form.addEventListener('change', (e) => { if (['lleva', 'paga'].includes(e.target.name)) avisarLleva(); });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const datos = leer();
    const errores = revisarPromocion(datos);
    mostrarErrores(form, errores);
    $('error-ids').textContent = errores.ids ?? '';
    $('error-ids').classList.toggle('hidden', !errores.ids);
    if (Object.keys(errores).length) { if (Object.keys(errores)[0] === 'ids') $('buscar-articulo').focus(); return; }
    await guardar(form, () => guardarPromocion(datos, promo?.idPromocion), (r) => mostrarDetalle(r.idPromocion, { aviso: promo ? 'Cambios guardados.' : 'Plantilla guardada. Ahora póngale fechas.' }));
  });
  pintarTipo();
  pintarOpciones();
  if (origen) panel.abrir(origen);
  $('f-nombre').focus();
}

/** Botón en «Guardando…», errores de la API en su campo y, si todo sale bien, la lista al día. */
async function guardar(form, llamada, alTerminar) {
  const boton = form.querySelector('[type="submit"]');
  const texto = boton.textContent;
  const general = $('form-error');
  general.classList.add('hidden');
  boton.disabled = true;
  boton.textContent = 'Guardando…';
  try {
    const r = await llamada();
    reemplazar(r);
    alTerminar(r);
  } catch (error) {
    if (error.detalle?.campos) mostrarErrores(form, error.detalle.campos);
    general.innerHTML = htmlError(error.message);
    general.classList.remove('hidden');
    boton.disabled = false;
    boton.textContent = texto;
  }
}

// --- Formulario de las fechas ----------------------------------------------------------

const MODOS = [['SEMANAL', 'Cada semana', 'Ciertos días, como todos los martes'], ['SEMANA', 'Una semana', 'De lunes a domingo'], ['TEMPORADA', 'Una temporada', 'De una fecha a otra']];

function modoDe(f) {
  if (!f.hasta || (f.dias.length && f.hasta > fechaIso(f.desde, 6))) return 'SEMANAL';
  const s = semanaDe(f.desde);
  return s.desde === f.desde && s.hasta === f.hasta ? 'SEMANA' : 'TEMPORADA';
}

function mostrarFechas(p, idFecha = null) {
  const actual = p.fechas.find((f) => f.idFecha === idFecha);
  const f = actual ?? { desde: HOY, hasta: null, dias: [] };
  estado.sucio = false;
  panelEl.setAttribute('aria-label', 'Fechas de la promoción');
  panelEl.innerHTML = `
    ${htmlCabecera(actual ? 'Cambiar fechas' : 'Poner fechas', `${escapar(p.nombre)} · ${textoTipo(p)}`)}
    <form id="form-fechas" data-ayuda="poner-fechas" class="flex flex-1 flex-col" novalidate>
      <div id="form-error" class="mb-4 hidden" role="alert"></div>
      <div class="flex flex-col gap-4 px-6">
        <fieldset><legend class="campo-etiqueta">Cuándo rige</legend>
          <div class="flex flex-col gap-2">${MODOS.map(([v, texto, ejemplo]) => `<label class="opcion"><input type="radio" name="modo" value="${v}" ${(actual ? modoDe(f) : 'SEMANAL') === v ? 'checked' : ''}><span><b>${texto}</b><small>${ejemplo}</small></span></label>`).join('')}</div>
        </fieldset>
        <div class="grid grid-cols-2 gap-3">
          ${campo({ nombre: 'desde', columna: 'desde', etiqueta: '<span id="etiqueta-desde">Desde</span>', obligatorio: true, control: entrada('desde', f.desde, 'type="date" class="tabular-nums"') })}
          <div id="caja-hasta">${campo({ nombre: 'hasta', columna: 'hasta', etiqueta: 'Hasta', control: entrada('hasta', f.hasta, 'type="date" class="tabular-nums"') })}</div>
        </div>
        <fieldset data-campo="dias"><legend class="campo-etiqueta">Días <span id="dias-opcional" class="opcional">opcional: sin marcar, todos</span></legend>
          <div class="grid grid-cols-7 gap-1">${DIAS.map((d, i) => `<label class="chip justify-center px-0"><input type="checkbox" name="dias" value="${i + 1}" aria-label="${d}" ${f.dias.includes(i + 1) ? 'checked' : ''}><span aria-hidden="true" class="first-letter:uppercase">${d.slice(0, 3)}</span></label>`).join('')}</div>
          <p class="campo-error hidden" id="error-dias"></p>
        </fieldset>
        <p id="resumen-fechas" class="aviso aviso-info" aria-live="polite"></p>
      </div>
      <div class="mt-auto grid grid-cols-2 gap-3 border-t border-borde-default px-6 pt-4 pb-6 max-xl:mt-6">
        <button type="button" class="btn btn-secundario" data-accion="cancelar">Cancelar</button>
        <button type="submit" class="btn btn-primario">Guardar fechas</button>
      </div>
    </form>`;
  const form = $('form-fechas');
  const leer = () => {
    const modo = form.elements.modo.value;
    const dias = [...form.querySelectorAll('[name="dias"]:checked')].map((c) => Number(c.value));
    const desde = form.elements.desde.value;
    const rango = modo === 'SEMANA' && desde ? semanaDe(desde) : { desde, hasta: form.elements.hasta.value || null };
    return { modo, datos: { ...rango, dias: dias.length === 7 ? [] : dias } };
  };
  const refrescar = () => {
    const { modo, datos } = leer();
    $('caja-hasta').classList.toggle('hidden', modo === 'SEMANA');
    $('dias-opcional').classList.toggle('hidden', modo === 'SEMANAL');
    $('etiqueta-desde').textContent = modo === 'SEMANA' ? 'Un día de esa semana' : 'Desde';
    // Marcar los siete días de «Cada semana» es válido: se guarda como todos los días
    const errores = revisarFechas({ ...datos, dias: form.querySelectorAll('[name="dias"]:checked').length === 7 ? [1, 2, 3, 4, 5, 6, 7] : datos.dias }, modo);
    $('resumen-fechas').classList.toggle('hidden', Boolean(Object.keys(errores).length));
    $('resumen-fechas').textContent = textoFechas({ ...datos, desde: datos.desde || HOY });
    return { datos, errores };
  };
  form.addEventListener('input', () => { estado.sucio = true; mostrarErrores(form, {}); refrescar(); });
  form.addEventListener('change', refrescar);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const { datos, errores } = refrescar();
    mostrarErrores(form, errores);
    if (Object.keys(errores).length) return;
    await guardar(form, () => guardarFechas(p.idPromocion, datos, idFecha), () => mostrarDetalle(p.idPromocion, { aviso: 'Fechas guardadas. El punto de venta la aplica sola esos días.' }));
  });
  refrescar();
  panel.enfocarTitulo(true);
}

// --- Vistas y eventos --------------------------------------------------------------------

function pintarVista() {
  for (const b of $('vistas').querySelectorAll('[data-vista]')) b.setAttribute('aria-pressed', String(b.dataset.vista === estado.vista));
  history.replaceState(null, '', `${location.pathname}?vista=${estado.vista}`);
  if (estado.vista === 'calendario') pintarCalendario(); else pintarPlantillas();
}

function cambiarVista(vista) {
  if (vista === estado.vista || !sePuedeSalir()) return;
  estado.vista = vista;
  estado.sucio = false;
  pintarVista();
  if (vista === 'calendario') mostrarDia(estado.dia);
  else panel.cerrar();
}

const ACCIONES = {
  mes: (b) => {
    const [a, m] = estado.mes.split('-').map(Number);
    estado.mes = fechaIso(new Date(a, m - 1 + Number(b.dataset.pasos), 1)).slice(0, 7);
    pintarCalendario();
    $('controles').querySelector(`[data-pasos="${b.dataset.pasos}"]`).focus();
  },
  hoy: () => { if (sePuedeSalir()) { estado.mes = HOY.slice(0, 7); mostrarDia(HOY); } },
  dia: (b) => {
    if (!sePuedeSalir()) return;
    mostrarDia(b.dataset.dia, b);
    const nuevo = $('contenido').querySelector(`.semana-dia[data-dia="${b.dataset.dia}"]`);
    panel.abrir(nuevo); // el botón se volvió a dibujar: al cerrar, el foco regresa al nuevo
    if (window.matchMedia('(min-width: 80rem)').matches) nuevo.focus();
  },
  filtro: (b) => { estado.filtro = b.dataset.filtro; pintarPlantillas(); $('contenido').querySelector(`[data-filtro="${estado.filtro}"]`).focus(); },
  ver: (b) => { if (sePuedeSalir()) mostrarDetalle(b.dataset.id, { origen: b }); },
  'ir-plantillas': () => cambiarVista('plantillas'),
  cerrar: () => panel.cerrar(),
  editar: () => mostrarFormulario(promoDe(estado.idPromocion)),
  cancelar: () => {
    if (!sePuedeSalir()) return;
    estado.sucio = false;
    if (estado.idPromocion) mostrarDetalle(estado.idPromocion); else panel.cerrar();
  },
  fechas: (b) => mostrarFechas(promoDe(estado.idPromocion), Number(b.dataset.idFecha) || null),
  'quitar-fechas': async (b) => {
    if (!confirm('¿Quitar estas fechas? La plantilla se conserva.')) return;
    await cambiar(b, () => quitarFechas(estado.idPromocion, Number(b.dataset.idFecha)), 'Fechas quitadas.');
  },
  activo: async (b) => {
    const activo = !promoDe(estado.idPromocion).activo;
    await cambiar(b, () => cambiarActivoPromocion(estado.idPromocion, activo), activo ? 'Plantilla activada.' : 'Plantilla desactivada. Ya no se aplica en el punto de venta.');
  },
};

async function cambiar(boton, llamada, aviso) {
  boton.disabled = true;
  try {
    const r = await llamada();
    reemplazar(r);
    mostrarDetalle(r.idPromocion, { aviso });
  } catch (error) {
    boton.disabled = false;
    $('error-fechas').textContent = error.message;
    $('error-fechas').classList.remove('hidden');
  }
}

async function iniciar() {
  $('principal').addEventListener('click', (e) => {
    const boton = e.target.closest('[data-accion]');
    if (boton && !boton.disabled) ACCIONES[boton.dataset.accion]?.(boton);
  });
  $('vistas').addEventListener('click', (e) => { const b = e.target.closest('[data-vista]'); if (b) cambiarVista(b.dataset.vista); });
  $('btn-nueva').addEventListener('click', (e) => {
    if (!sePuedeSalir()) return;
    estado.idPromocion = null;
    if (estado.vista === 'plantillas') pintarPlantillas();
    mostrarFormulario(null, e.currentTarget);
  });
  $('btn-nueva').disabled = true;
  try {
    await cargar();
    $('btn-nueva').disabled = false;
    pintarVista();
    if (estado.vista === 'calendario') mostrarDia(HOY);
  } catch (error) {
    $('contenido').innerHTML = `<div class="aviso aviso-error" role="alert">${icono('alerta')}<p>${escapar(error.message)}</p></div>`;
  }
}

if (sesion) iniciar();
else if (usuario) {
  $('principal').innerHTML = `<div class="p-4 sm:px-8 sm:py-6"><div class="aviso aviso-info max-w-xl">${icono('candado')}<p><b class="block font-semibold">Promociones es de la administradora y la recepción.</b>Los descuentos de cada venta se ven en Facturación.</p></div></div>`;
}
