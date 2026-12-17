/**
 * comisionesController.js — Ligia Manzano Salón
 * Pantalla Comisiones y planilla: comisiones de la quincena, planilla y su cierre, Quincena 25 y aguinaldo.
 * Los montos los calcula la API; aquí solo se muestran, se ajustan antes de cerrar y se exportan. Recibos: recibos-imprimir.html.
 *
 * URL: comisiones.html?vista=planilla&inicio=2026-12-01  ·  ?vista=AGUINALDO&anio=2026  ·  ?empleado=3 (abre sus comisiones; desde Empleados)
 */
import { montarLayout } from '../utils/layout.js';
import { PLANILLA_LISTA } from '../config.js';
import { icono } from '../utils/icons.js';
import { escapar, dinero, numero, plural, fechaCorta, fechaLarga, fechaHora, fechaIso, lineasNegocio, MESES } from '../utils/formato.js';
import { campo, aviso, entrada, mostrarErrores } from '../utils/formulario.js';
import { crearPanel, htmlCabecera, htmlError, htmlExito } from '../utils/panel.js';
import { crearXlsx, descargar } from '../utils/xlsx.js';
import { quincenaDe, quincenaSiguiente, quincenaAnterior, tocaRecalculo, AGUINALDO_EXENTO } from '../utils/planilla.js';
import { obtenerQuincena, obtenerComisiones, guardarAjuste, validarAjuste, cerrar, reabrir, obtenerPrestacion, pagar } from '../services/planillaService.js';

const sesion = montarLayout();
const $ = (id) => document.getElementById(id);
const panelEl = $('panel');

/** Quién entra (la API también responde 403). Recepción no ve sueldos. */
const ROLES = ['ADMINISTRADOR', 'CONTADOR', 'AUDITOR'];
const VISTAS = [['comisiones', 'Comisiones'], ['planilla', 'Planilla'], ['QUINCENA_25', 'Quincena 25'], ['AGUINALDO', 'Aguinaldo']];
const HOY = fechaIso();
const ANIO = Number(HOY.slice(0, 4));
const SIN_CAMBIOS = 'Hay cambios sin guardar. ¿Salir sin guardar?';
const BOTON = 'btn btn-secundario h-9 px-3 text-sm';

const estado = { vista: 'comisiones', inicio: '', anio: null, datos: null, idSeleccionado: null, formularioSucio: false, peticion: 0 };
const esQuincena = () => estado.vista === 'comisiones' || estado.vista === 'planilla';

/** '1 al 15 de diciembre de 2026' */
const tituloQuincena = ({ inicio, fin }) => `${Number(inicio.slice(8))} al ${Number(fin.slice(8))} de ${MESES[Number(inicio.slice(5, 7)) - 1]} de ${inicio.slice(0, 4)}`;
const menos = (n) => (n ? `−${dinero(n)}` : dinero(0));
const conSigno = (n) => (n < 0 ? `<span class="text-estado-error">−${dinero(-n)}</span>` : dinero(n));

const panel = crearPanel({
  panel: panelEl,
  fondo: $('fondo-panel'),
  vacio: '',
  alCerrar: () => {
    if (estado.formularioSucio && !confirm(SIN_CAMBIOS)) return false;
    estado.formularioSucio = false;
    estado.idSeleccionado = null;
    marcarFila();
    return true;
  },
});

const sePuedeSalir = () => !estado.formularioSucio || confirm(SIN_CAMBIOS);

// --- Tablas ------------------------------------------------------------------

/** columnas: [{ h, c: (fila) => html, t?: html del total, izq? }]. La primera es la persona: su botón abre el panel. */
function htmlTabla(columnas, filas, { etiqueta, boton = true }) {
  const alinear = (c) => (c.izq ? 'text-left' : 'text-right');
  return `<div class="tarjeta overflow-hidden rounded-grande"><div class="overflow-x-auto">
    <table class="w-full text-15 tabular-nums" aria-label="${etiqueta}">
      <thead class="bg-fondo-sutil text-13 text-texto-secundario"><tr class="border-b border-borde-default">
        <th scope="col" class="sticky left-0 bg-fondo-sutil px-4 py-2 text-left font-semibold">Empleada</th>
        ${columnas.map((c) => `<th scope="col" class="px-2 py-2 font-semibold last:pr-4 ${alinear(c)}">${c.h}</th>`).join('')}
      </tr></thead>
      <tbody>${filas.map((f) => `<tr data-fila="${f.idEmpleado}" class="group border-b border-neutro-100 ${boton ? 'cursor-pointer hover:bg-fondo-sutil' : ''} aria-[current=true]:bg-fondo-sutil">
        <th scope="row" class="sticky left-0 bg-fondo-superficie px-4 py-2 text-left font-normal group-aria-[current=true]:bg-fondo-sutil ${boton ? 'group-hover:bg-fondo-sutil' : ''}">
          ${boton ? `<button type="button" data-id="${f.idEmpleado}" class="cursor-pointer text-left"><b class="block font-semibold whitespace-nowrap">${escapar(f.nombre)}</b></button>` : `<b class="block font-semibold whitespace-nowrap">${escapar(f.nombre)}</b>`}
          <small class="block text-13 whitespace-nowrap text-texto-secundario">${f.detalle ?? escapar(f.puesto)}</small>
        </th>
        ${columnas.map((c) => `<td class="px-2 py-2 whitespace-nowrap last:pr-4 ${alinear(c)}">${c.c(f)}</td>`).join('')}
      </tr>`).join('')}</tbody>
      <tfoot><tr class="bg-fondo-sutil font-semibold">
        <th scope="row" class="sticky left-0 bg-fondo-sutil px-4 py-3 text-left font-semibold">Total</th>
        ${columnas.map((c) => `<td class="px-2 py-3 whitespace-nowrap last:pr-4 ${alinear(c)}">${c.t ?? ''}</td>`).join('')}
      </tr></tfoot>
    </table></div></div>`;
}

const htmlCifras = (cifras) => `<dl class="grid grid-cols-2 gap-3 @2xl:grid-cols-4">${cifras.map(([texto, valor, pie]) =>
  `<div class="tarjeta px-4 py-3"><dt class="text-13 text-texto-secundario">${texto}</dt><dd class="text-xl font-semibold tabular-nums">${valor}</dd>${pie ? `<dd class="text-13 text-texto-secundario">${pie}</dd>` : ''}</div>`).join('')}</dl>`;

const nota = (texto) => `<p class="px-1 text-13 text-texto-secundario">${texto}</p>`;
const vacio = (texto) => `<div class="tarjeta rounded-grande px-4 py-10 text-center text-texto-secundario">${texto}</div>`;

function pintarComisiones(d) {
  const t = d.totales;
  const cerrada = d.estado === 'CERRADA';
  const faltan = Math.round((Date.parse(d.fin) - Date.parse(HOY)) / 864e5);
  const cierre = cerrada ? ['Estado', 'Cerrada', fechaCorta(d.cerradaEn)] : faltan > 0 ? ['Días para el cierre', numero(faltan), `el ${fechaLarga(d.fin)}`] : ['Cierre', faltan === 0 ? 'Hoy' : 'Pendiente', faltan === 0 ? '' : `terminó el ${fechaLarga(d.fin)}`];
  if (!d.empleados.length) return vacio('No hay empleadas en esta quincena.');
  return `${htmlCifras([[cerrada ? 'Comisiones pagadas' : 'Comisiones acumuladas', dinero(t.comisiones)], ['Por servicios', dinero(t.comisionServicios)], ['Por productos', dinero(t.comisionProductos), plural(t.productosVendidos, 'producto', 'productos')], cierre])}
    ${htmlTabla([
      { h: 'Servicios sin IVA', c: (e) => dinero(e.serviciosSinIva), t: dinero(t.serviciosSinIva) },
      { h: 'Com. servicios', c: (e) => dinero(e.comisionServicios), t: dinero(t.comisionServicios) },
      { h: 'Productos', c: (e) => numero(e.productosVendidos), t: numero(t.productosVendidos) },
      { h: 'Com. productos', c: (e) => dinero(e.comisionProductos), t: dinero(t.comisionProductos) },
      { h: 'Total', c: (e) => `<b class="font-semibold">${conSigno(e.comisiones)}</b>`, t: dinero(t.comisiones) },
    ], d.empleados, { etiqueta: 'Comisiones por empleada' })}
    ${nota('La comisión de un servicio es un porcentaje de su precio sin IVA y descuento; la de un producto es un monto fijo por unidad (Configuración → Reglas del negocio). Una factura anulada o una nota de crédito resta su comisión; si la quincena ya se pagó, se descuenta en la siguiente.')}`;
}

function pintarPlanilla(d) {
  const t = d.totales;
  if (!d.empleados.length) return vacio('No hay empleadas en esta quincena.');
  const si = (clave, columna) => (t[clave] ? [columna] : []); // vacación y otros descuentos solo cuando hay
  const filas = d.empleados.map((e) => ({ ...e, detalle: `${plural(e.diasTrabajados, 'día', 'días')}${e.ajuste ? ' · <span class="text-estado-aviso">con ajustes</span>' : ''}` }));
  const recalculo = tocaRecalculo(d.inicio) && d.estado === 'ABIERTA';
  return `${recalculo ? aviso('aviso-aviso', 'advertencia', `La renta de esta quincena lleva recálculo (${d.inicio.slice(5, 7) === '06' ? 'enero a junio' : 'todo el año'}). El sistema solo aplica la tabla quincenal: si a alguien le toca otro monto, escríbalo en sus ajustes.`) : ''}
    ${htmlTabla([
      { h: 'Salario', c: (e) => dinero(e.salario), t: dinero(t.salario) },
      ...si('vacacion', { h: 'Vacación', c: (e) => dinero(e.vacacion), t: dinero(t.vacacion) }),
      { h: 'Comisiones', c: (e) => conSigno(e.comisiones), t: dinero(t.comisiones) },
      { h: 'Devengado', c: (e) => dinero(e.devengado), t: dinero(t.devengado) },
      { h: 'ISSS', c: (e) => dinero(e.isss), t: dinero(t.isss) },
      { h: 'AFP', c: (e) => dinero(e.afp), t: dinero(t.afp) },
      { h: 'Renta', c: (e) => `${dinero(e.renta)}${e.rentaManual ? '<span title="Escrita a mano">*</span>' : ''}`, t: dinero(t.renta) },
      ...si('otrosDescuentos', { h: 'Otros', c: (e) => dinero(e.otrosDescuentos), t: dinero(t.otrosDescuentos) }),
      { h: 'Líquido', c: (e) => `<b class="font-semibold">${conSigno(e.liquido)}</b>`, t: dinero(t.liquido) },
    ], filas, { etiqueta: 'Planilla de la quincena' })}
    ${nota(`Salario: el sueldo del mes ÷ 30 × los días (toda quincena completa vale 15). ISSS y AFP se calculan sobre lo devengado; la renta, sobre lo que queda, con la tabla quincenal de Hacienda.${filasConMarca(d) ? ' * Renta escrita a mano.' : ''} No incluye los aportes del salón.`)}`;
}
const filasConMarca = (d) => d.empleados.some((e) => e.rentaManual);

const ES_AGUINALDO = () => estado.vista === 'AGUINALDO';
function calculoPrestacion(e) {
  if (!e.aplica) return 'Pasa de $1,500 al mes';
  if (ES_AGUINALDO()) return e.completo ? `${numero(e.factor)} días de salario` : `${plural(e.diasComputados, 'día', 'días')} × 15 ÷ 365 = ${e.factor}`;
  return e.completo ? '50 % del salario' : `50 % ÷ 365 × ${plural(e.diasComputados, 'día', 'días')}`;
}

function pintarPrestacion(d) {
  if (!d.empleados.length) return vacio('No hay empleadas para este pago.');
  return `${htmlTabla([
    { h: 'Ingreso', c: (e) => fechaCorta(e.fechaIngreso) },
    { h: 'Salario mensual', c: (e) => dinero(e.sueldoBaseMensual) },
    { h: 'Cálculo', izq: true, c: calculoPrestacion },
    { h: 'Monto', c: (e) => `<b class="font-semibold">${e.aplica ? dinero(e.monto) : 'No aplica'}</b>`, t: dinero(d.total) },
    { h: 'Estado', c: (e) => (e.estado === 'PAGADA' ? `<span class="insignia insignia-ok">Pagado ${fechaCorta(e.fechaPago)}</span>` : e.aplica ? '<span class="insignia insignia-aviso">Pendiente</span>' : '') },
  ], d.empleados, { etiqueta: d.tipo === 'AGUINALDO' ? 'Aguinaldo por empleada' : 'Quincena 25 por empleada', boton: false })}
  ${nota(d.tipo === 'AGUINALDO'
    ? 'Días de salario según la antigüedad al 12 de diciembre: de 1 a 3 años, 15; de 3 a 10, 19; desde 10, 21. Con menos de un año, proporcional. El día de salario es el sueldo del mes ÷ 30, sin comisiones.'
    : 'La mitad del salario mensual, sin comisiones, por el año que va del 15 de enero al 14 de enero. Con menos de un año, proporcional a los días. Solo para salarios de hasta $1,500 al mes.')}`;
}

// --- Encabezado y acciones -----------------------------------------------------

function pintarEncabezado() {
  for (const b of $('vistas').querySelectorAll('[data-vista]')) b.setAttribute('aria-pressed', String(b.dataset.vista === estado.vista));
  const d = estado.datos;
  const boton = (id, icon, texto, clase = BOTON) => `<button type="button" id="${id}" class="${clase}">${icono(icon)}${texto}</button>`;
  if (esQuincena()) {
    const q = d ?? (estado.inicio ? quincenaDe(estado.inicio) : null);
    $('titulo-periodo').textContent = q ? tituloQuincena(q) : 'Cargando…';
    $('subtitulo').textContent = !d ? '' : d.estado === 'CERRADA' ? `La cerró ${d.cerradaPor ?? '—'} · ${fechaHora(d.cerradaEn)}` : d.fin >= HOY ? `En curso: cierra el ${fechaLarga(d.fin)}` : 'Terminada, falta cerrarla';
    $('insignia').innerHTML = !d ? '' : d.estado === 'CERRADA' ? '<span class="insignia insignia-ok">Cerrada</span>' : '<span class="insignia insignia-aviso">Abierta</span>';
    $('anterior').setAttribute('aria-label', 'Quincena anterior');
    $('siguiente').setAttribute('aria-label', 'Quincena siguiente');
    $('siguiente').disabled = !q || quincenaSiguiente(q).inicio > HOY;
    $('acciones').innerHTML = !d?.empleados.length ? '' : [
      boton('excel', 'descargar', 'Descargar Excel'),
      ...(estado.vista === 'planilla' ? [boton('recibos', 'imprimir', 'Imprimir recibos'), boton('ver-cierre', 'comisiones', d.estado === 'CERRADA' ? 'Ver el cierre' : 'Cerrar quincena', `${BOTON} xl:hidden`)] : []),
    ].join('');
  } else {
    $('titulo-periodo').textContent = `${ES_AGUINALDO() ? 'Aguinaldo' : 'Quincena 25 de enero de'} ${estado.anio}`;
    $('subtitulo').textContent = d ? `Se paga del ${fechaLarga(d.pagoDesde)} al ${fechaLarga(d.pagoHasta)}` : '';
    const pagada = d?.total > 0 && d.totalPendiente === 0;
    $('insignia').innerHTML = !d ? '' : pagada ? '<span class="insignia insignia-ok">Pagado</span>' : '<span class="insignia insignia-aviso">Pendiente</span>';
    $('anterior').setAttribute('aria-label', 'Año anterior');
    $('siguiente').setAttribute('aria-label', 'Año siguiente');
    $('siguiente').disabled = estado.anio >= (ES_AGUINALDO() ? ANIO : ANIO + 1);
    $('acciones').innerHTML = !d?.empleados.length ? '' : [boton('excel', 'descargar', 'Descargar Excel'), boton('recibos', 'imprimir', 'Imprimir comprobantes'), boton('ver-cierre', 'comisiones', 'Ver el pago', `${BOTON} xl:hidden`)].join('');
  }
}

const parametros = () => new URLSearchParams(esQuincena() ? { vista: estado.vista, inicio: estado.inicio } : { vista: estado.vista, anio: estado.anio });

function pintar() {
  const d = estado.datos;
  pintarEncabezado();
  $('contenido').innerHTML = { comisiones: pintarComisiones, planilla: pintarPlanilla }[estado.vista]?.(d) ?? pintarPrestacion(d);
  marcarFila();
  history.replaceState(null, '', `${location.pathname}?${parametros()}`);
}

function marcarFila() {
  for (const fila of $('contenido').querySelectorAll('[data-fila]')) {
    if (Number(fila.dataset.fila) === estado.idSeleccionado) fila.setAttribute('aria-current', 'true');
    else fila.removeAttribute('aria-current');
  }
}

/** Lo que muestra el panel cuando no hay nadie elegido: en pantalla ancha siempre está a la vista. */
function mostrarResumen(mensaje = '') {
  estado.idSeleccionado = null;
  estado.formularioSucio = false;
  marcarFila();
  if (!estado.datos?.empleados.length) { panelEl.innerHTML = ''; return; }
  if (estado.vista === 'comisiones') {
    panelEl.innerHTML = `<div class="m-auto max-w-60 p-6 text-center text-texto-secundario">${icono('comisiones', 'mx-auto mb-3 size-8 text-texto-deshabilitado')}<p>Elija una empleada para ver de qué ventas salen sus comisiones.</p></div>`;
  } else if (estado.vista === 'planilla') mostrarCierre(mensaje);
  else mostrarPago(mensaje);
}

async function cargar() {
  const id = ++estado.peticion;
  estado.datos = null;
  estado.idSeleccionado = null;
  estado.formularioSucio = false;
  pintarEncabezado();
  $('contenido').innerHTML = '<p class="px-1 py-10 text-center text-texto-secundario">Cargando…</p>';
  panelEl.innerHTML = '';
  try {
    const datos = esQuincena() ? await obtenerQuincena(estado.inicio) : await obtenerPrestacion(estado.vista, estado.anio);
    if (id !== estado.peticion) return;
    estado.datos = datos;
    if (esQuincena()) estado.inicio = datos.inicio;
    pintar();
    mostrarResumen();
    const pedida = estado.empleadoPedido;
    estado.empleadoPedido = null; // solo la primera vez
    if (pedida) document.querySelector(`[data-fila="${pedida}"]`)?.click();
  } catch (error) {
    if (id !== estado.peticion) return;
    $('contenido').innerHTML = aviso('aviso-error', 'alerta', error.message);
  }
}

// --- Panel: movimientos de comisión de una empleada ------------------------------

const MOTIVO = { ANULACION: 'Factura anulada', NOTA_CREDITO: 'Nota de crédito', DEVOLUCION: 'Devolución' };

function htmlMovimiento(c) {
  const resta = c.monto < 0;
  const calculo = c.tipo === 'SERVICIO' ? `${c.porcentaje} % de ${dinero(Math.abs(c.baseSinIva))}` : plural(c.cantidad, 'unidad', 'unidades');
  return `<li class="flex items-start justify-between gap-3 border-b border-neutro-100 py-2">
    <span class="min-w-0"><b class="block font-semibold">${escapar(c.descripcion)}</b><small class="block text-13 text-texto-secundario">${fechaCorta(c.fecha)} · ${calculo}</small>${resta ? `<small class="block text-13 font-semibold text-estado-error">${MOTIVO[c.motivo] ?? 'Se resta'}</small>` : ''}</span>
    <span class="shrink-0">${conSigno(c.monto)}</span></li>`;
}

async function mostrarComisiones(e) {
  panelEl.setAttribute('aria-label', `Comisiones de ${e.nombre}`);
  panelEl.innerHTML = `
    ${htmlCabecera(e.nombre, escapar(e.puesto), { conIniciales: true })}
    <dl class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 px-6 text-sm tabular-nums">
      <dt class="text-texto-secundario">Servicios sin IVA</dt><dd class="text-right">${dinero(e.serviciosSinIva)}</dd>
      <dt class="text-texto-secundario">Comisión por servicios</dt><dd class="text-right">${dinero(e.comisionServicios)}</dd>
      <dt class="text-texto-secundario">Comisión por ${plural(e.productosVendidos, 'producto', 'productos')}</dt><dd class="text-right">${dinero(e.comisionProductos)}</dd>
      <dt class="font-semibold">Total de la quincena</dt><dd class="text-right font-semibold">${conSigno(e.comisiones)}</dd>
    </dl>
    <div class="separa"></div>
    <section class="panel-seccion pb-6"><h3 class="panel-titulo">Movimientos</h3><div id="movimientos" class="text-15 tabular-nums"><p class="text-texto-secundario">Cargando…</p></div></section>`;
  panel.enfocarTitulo();
  let html;
  try {
    const movimientos = await obtenerComisiones(estado.inicio, e.idEmpleado);
    html = movimientos.length ? `<ul>${movimientos.map(htmlMovimiento).join('')}</ul>` : '<p class="text-texto-secundario">Todavía no tiene comisiones en esta quincena.</p>';
  } catch (error) {
    html = aviso('aviso-error', 'alerta', error.message);
  }
  if (estado.idSeleccionado === e.idEmpleado && $('movimientos')) $('movimientos').innerHTML = html;
}

// --- Panel: la línea de una empleada y sus ajustes ---------------------------------

const par = (texto, valor, fuerte = false) => `<dt class="${fuerte ? 'font-semibold' : 'text-texto-secundario'}">${texto}</dt><dd class="text-right ${fuerte ? 'font-semibold' : ''}">${valor}</dd>`;
const montoOpcional = (nombre, etiqueta, valor, ayuda, propuesto = '0.00') => campo({
  nombre, columna: nombre, etiqueta, ayuda,
  control: `<span class="text-texto-secundario">$</span><input id="f-${nombre}" name="${nombre}" type="number" inputmode="decimal" min="0" step="0.01" value="${valor ?? ''}" placeholder="${propuesto}" aria-describedby="ayuda-${nombre}" class="tabular-nums">`,
});

function mostrarLinea(e, mensaje = '') {
  const a = e.ajuste;
  const abierta = estado.datos.estado === 'ABIERTA';
  panelEl.setAttribute('aria-label', `Planilla de ${e.nombre}`);
  const faltan = [...(e.afpAdministradora ? [] : ['el número de AFP']), ...(e.cotizaIsss ? [] : ['el número de ISSS'])];
  panelEl.innerHTML = `
    ${htmlCabecera(e.nombre, `${escapar(e.puesto)} · ${dinero(e.sueldoBaseMensual)} al mes`, { conIniciales: true })}
    ${mensaje ? htmlExito(mensaje) : ''}
    ${faltan.length ? `<div class="mx-6 mb-4">${aviso('aviso-aviso', 'advertencia', `Le falta ${faltan.join(' y ')} en su ficha de Empleados: no se le descuenta.`)}</div>` : ''}
    <dl class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 px-6 text-sm tabular-nums">
      ${par(`Salario (${plural(e.diasTrabajados, 'día', 'días')})`, dinero(e.salario))}
      ${e.vacacion ? par('Recargo por vacación (30 %)', dinero(e.vacacion)) : ''}
      ${par('Comisiones', conSigno(e.comisiones))}
      ${par('Devengado', dinero(e.devengado), true)}
      ${par('ISSS', menos(e.isss))}
      ${par(`AFP${e.afpAdministradora ? ` ${e.afpAdministradora === 'CRECER' ? 'Crecer' : 'Confía'}` : ''}`, menos(e.afp))}
      ${par(`Renta${e.rentaManual ? ' (escrita a mano)' : ''}`, menos(e.renta))}
      ${e.otrosDescuentos ? par('Otros descuentos', menos(e.otrosDescuentos)) : ''}
      ${par('Líquido a pagar', conSigno(e.liquido), true)}
    </dl>
    ${!abierta ? (a?.motivo ? `<p class="px-6 pt-4 text-sm text-texto-secundario">Ajuste: ${escapar(a.motivo)}</p>` : '') : `
    <div class="separa"></div>
    <form id="form-ajuste" class="flex flex-1 flex-col" novalidate>
      <div class="flex flex-col gap-4 px-6">
        <h3 class="text-sm font-semibold text-texto-secundario">Ajustes de esta quincena</h3>
        <label class="opcion"><input type="checkbox" name="conVacacion" ${a?.conVacacion ? 'checked' : ''}><span><b>Toma vacación</b><small>Suma el 30 % del salario de la quincena.</small></span></label>
        ${campo({ nombre: 'diasTrabajados', columna: 'dias_trabajados', etiqueta: 'Días pagados', ayuda: `El sistema calcula ${e.diasSistema}. Cámbielo si hubo días sin goce de sueldo.`, control: entrada('diasTrabajados', a?.diasTrabajados, `type="number" inputmode="numeric" min="0" max="15" step="1" placeholder="${e.diasSistema}" aria-describedby="ayuda-diasTrabajados" class="tabular-nums"`) })}
        ${montoOpcional('otrosDescuentos', 'Otros descuentos', a?.otrosDescuentos || null, 'Préstamos, anticipos, cuota alimenticia.')}
        ${montoOpcional('renta', 'Renta', a?.renta, `El sistema calcula ${dinero(e.rentaSistema)}. Déjelo vacío para usar esa.`, e.rentaSistema.toFixed(2))}
        ${campo({ nombre: 'motivo', columna: 'motivo', etiqueta: 'Motivo', ayuda: 'Obligatorio si cambia los días, los descuentos o la renta. Sale en el recibo.', control: entrada('motivo', a?.motivo, 'maxlength="150" autocomplete="off" aria-describedby="ayuda-motivo"') })}
        <div data-error class="aviso aviso-error hidden" role="alert"></div>
      </div>
      <div class="mt-auto grid grid-cols-2 gap-3 px-6 pt-6 pb-6">
        <button type="button" class="btn btn-secundario" data-accion="cerrar">Volver</button>
        <button type="submit" class="btn btn-primario">Guardar ajustes</button>
      </div>
    </form>`}`;
  const form = $('form-ajuste');
  form?.addEventListener('input', () => { estado.formularioSucio = true; });
  form?.addEventListener('submit', (ev) => { ev.preventDefault(); enviarAjuste(form, e); });
  panel.enfocarTitulo(Boolean(mensaje));
}

async function enviarAjuste(form, e) {
  const n = (nombre) => (form.elements[nombre].value.trim() === '' ? null : Number(form.elements[nombre].value));
  const datos = { diasTrabajados: n('diasTrabajados'), conVacacion: form.elements.conVacacion.checked, otrosDescuentos: n('otrosDescuentos') ?? 0, renta: n('renta'), motivo: form.elements.motivo.value.trim() || null };
  const error = form.querySelector('[data-error]');
  error.classList.add('hidden');
  const campos = validarAjuste(datos);
  mostrarErrores(form, campos);
  if (Object.keys(campos).length) return;
  const boton = form.querySelector('[type="submit"]');
  boton.disabled = true;
  boton.textContent = 'Guardando…';
  try {
    estado.datos = await guardarAjuste(estado.inicio, e.idEmpleado, datos);
    estado.formularioSucio = false;
    pintar();
    mostrarLinea(estado.datos.empleados.find((x) => x.idEmpleado === e.idEmpleado), 'Ajustes guardados.');
  } catch (err) {
    if (err.detalle?.campos) mostrarErrores(form, err.detalle.campos);
    error.innerHTML = `${icono('alerta')}<p>${escapar(err.message)}</p>`;
    error.classList.remove('hidden');
    boton.disabled = false;
    boton.textContent = 'Guardar ajustes';
  }
}

/** En pantalla ancha el resumen siempre está a la vista: ahí no lleva botón de cerrar. */
const cabeceraResumen = (titulo, subtitulo) => htmlCabecera(titulo, subtitulo).replace('ml-auto grid', 'ml-auto grid xl:hidden');

// --- Panel: cerrar la quincena -------------------------------------------------------

/** Lo que conviene revisar antes de cerrar. `grave`: no deja cerrar. */
function revisionCierre(d) {
  const lista = [];
  const pendiente = d.porCerrar && d.porCerrar < d.inicio ? d.porCerrar : null;
  if (pendiente) lista.push({ grave: true, texto: `Primero cierre la quincena del ${tituloQuincena(quincenaDe(pendiente))}.`, accion: `<button type="button" class="font-semibold underline underline-offset-2" data-ir="${pendiente}">Ir a esa quincena</button>` });
  else if (d.porCerrar && d.porCerrar > d.inicio) lista.push({ grave: true, texto: 'Esta quincena es anterior a la primera que se cerró en el sistema.' });
  for (const e of d.empleados.filter((x) => x.liquido < 0)) lista.push({ grave: true, texto: `A ${escapar(e.nombre)} los descuentos le pasan de lo devengado: revise sus ajustes.` });
  if (d.fin >= HOY) lista.push({ texto: `La quincena termina el ${fechaLarga(d.fin)}. Las ventas que falten pasan a la siguiente.` });
  if (d.revision.facturasRechazadas) lista.push({ texto: `Hay ${plural(d.revision.facturasRechazadas, 'factura rechazada', 'facturas rechazadas')} por Hacienda en estas fechas.`, accion: '<a class="font-semibold underline underline-offset-2" href="facturacion.html">Ir a Facturación</a>' });
  if (d.revision.cajaAbierta) lista.push({ texto: `La caja del ${fechaLarga(d.revision.cajaAbierta)} sigue abierta.`, accion: '<a class="font-semibold underline underline-offset-2" href="pos.html">Ir al punto de venta</a>' });
  const sinCotizar = d.empleados.filter((e) => !e.afpAdministradora || !e.cotizaIsss);
  if (sinCotizar.length) lista.push({ texto: `Sin número de AFP o de ISSS, no se les descuenta: ${sinCotizar.map((e) => escapar(e.nombre)).join(', ')}.` });
  return lista;
}

function mostrarCierre(mensaje = '') {
  const d = estado.datos;
  const t = d.totales;
  const cerrada = d.estado === 'CERRADA';
  const revision = cerrada ? [] : revisionCierre(d);
  const bloqueada = revision.some((r) => r.grave);
  panelEl.setAttribute('aria-label', 'Cierre de la quincena');
  panelEl.innerHTML = `
    ${cabeceraResumen(cerrada ? 'Quincena cerrada' : 'Cerrar quincena', `${tituloQuincena(d)} · ${plural(d.empleados.length, 'empleada', 'empleadas')}`)}
    ${mensaje ? htmlExito(mensaje) : ''}
    <div class="px-6 pb-4"><p class="text-13 text-texto-secundario">Total a pagar</p><p class="text-3xl font-semibold tabular-nums">${dinero(t.liquido)}</p></div>
    <dl class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 px-6 text-sm tabular-nums">
      ${par('Salarios', dinero(t.salario))}${t.vacacion ? par('Vacación', dinero(t.vacacion)) : ''}${par('Comisiones', conSigno(t.comisiones))}${par('Devengado', dinero(t.devengado), true)}
      ${par('ISSS', menos(t.isss))}${par('AFP', menos(t.afp))}${par('Renta', menos(t.renta))}${t.otrosDescuentos ? par('Otros descuentos', menos(t.otrosDescuentos)) : ''}
    </dl>
    ${cerrada ? '' : `<div class="separa"></div><section class="panel-seccion"><h3 class="panel-titulo">Antes de cerrar</h3>
      ${revision.length ? `<ul class="flex flex-col gap-3 text-sm">${revision.map((r) => `<li class="flex gap-2">${icono(r.grave ? 'alerta' : 'advertencia', `mt-0.5 size-[18px] ${r.grave ? 'text-estado-error' : 'text-estado-aviso'}`)}<span>${r.texto}${r.accion ? `<span class="mt-0.5 block">${r.accion}</span>` : ''}</span></li>`).join('')}</ul>`
        : `<p class="flex gap-2 text-sm">${icono('exito', 'mt-0.5 size-[18px] text-estado-exito')}<span>Facturas y cajas al día.</span></p>`}</section>`}
    <div class="mt-auto flex flex-col gap-3 px-6 pt-6 pb-6">
      <div id="cierre-error" class="aviso aviso-error hidden" role="alert"></div>
      ${!cerrada ? `<p class="text-13 text-texto-secundario">Al cerrar, los montos y las comisiones quedan fijos. Una anulación posterior se descuenta en la quincena siguiente.</p>
        <button type="button" class="btn btn-primario" data-accion="cerrar-quincena" ${bloqueada ? 'disabled' : ''}>Cerrar quincena</button>`
        : d.contabilizada ? '<p class="text-13 text-texto-secundario">Ya está contabilizada. Para reabrirla, borre primero el borrador o anule la partida en Contabilidad.</p>'
          : `<a class="btn btn-secundario" href="contabilizar.html">Ir a contabilizarla</a>
        ${d.reabrible ? `<details class="text-sm"><summary class="cursor-pointer font-semibold">Reabrir la quincena</summary>
          <form id="form-reabrir" class="mt-3 flex flex-col gap-3" novalidate>${campo({ nombre: 'motivo', columna: 'motivo', etiqueta: 'Motivo', obligatorio: true, ayuda: 'Queda en la bitácora. Los montos se vuelven a calcular.', control: entrada('motivo', '', 'maxlength="150" autocomplete="off" aria-describedby="ayuda-motivo"') })}
          <button type="submit" class="btn btn-secundario">Reabrir</button></form></details>` : '<p class="text-13 text-texto-secundario">Solo se puede reabrir la última quincena cerrada.</p>'}`}
    </div>`;
  $('form-reabrir')?.addEventListener('submit', (e) => { e.preventDefault(); reabrirActual(e.currentTarget); });
}

function errorCierre(mensaje) {
  const caja = $('cierre-error');
  caja.innerHTML = `${icono('alerta')}<p>${escapar(mensaje)}</p>`;
  caja.classList.remove('hidden');
}

async function cerrarActual(boton) {
  const d = estado.datos;
  if (!confirm(`¿Cerrar la quincena del ${tituloQuincena(d)} por ${dinero(d.totales.liquido)}?`)) return;
  boton.disabled = true;
  boton.textContent = 'Cerrando…';
  try {
    estado.datos = await cerrar(d.inicio, d.totales.liquido);
    pintar();
    mostrarCierre('Quincena cerrada. Ya puede imprimir los recibos.');
  } catch (error) {
    if (error.detalle?.codigo === 'PLANILLA_CAMBIO') { // que se vean los montos nuevos
      const nuevos = await obtenerQuincena(d.inicio).catch(() => null);
      if (nuevos) { estado.datos = nuevos; pintar(); mostrarCierre(); }
    }
    errorCierre(error.message);
    const actual = panelEl.querySelector('[data-accion="cerrar-quincena"]');
    if (actual) { actual.disabled = false; actual.textContent = 'Cerrar quincena'; }
  }
}

async function reabrirActual(form) {
  const motivo = form.elements.motivo.value.trim();
  mostrarErrores(form, motivo ? {} : { motivo: 'Escriba por qué se reabre.' });
  if (!motivo) return;
  const boton = form.querySelector('[type="submit"]');
  boton.disabled = true;
  try {
    estado.datos = await reabrir(estado.inicio, motivo);
    pintar();
    mostrarCierre('Quincena reabierta: los montos se calcularon otra vez.');
  } catch (error) {
    boton.disabled = false;
    errorCierre(error.message);
  }
}

// --- Panel: pagar el aguinaldo o la Quincena 25 ----------------------------------------

function mostrarPago(mensaje = '') {
  const d = estado.datos;
  const nombre = ES_AGUINALDO() ? 'Aguinaldo' : 'Quincena 25';
  const aplican = d.empleados.filter((e) => e.aplica);
  const suma = (filas) => filas.reduce((s, e) => s + e.monto, 0);
  const completos = aplican.filter((e) => e.completo);
  const parciales = aplican.filter((e) => !e.completo);
  const pagada = d.total > 0 && d.totalPendiente === 0;
  const temprano = HOY < d.pagoDesde;
  const sobreExento = ES_AGUINALDO() ? aplican.filter((e) => e.monto > AGUINALDO_EXENTO) : [];
  panelEl.setAttribute('aria-label', `Pago: ${nombre}`);
  panelEl.innerHTML = `
    ${cabeceraResumen(`${nombre} ${d.anio}`, plural(aplican.length, 'empleada', 'empleadas'))}
    ${mensaje ? htmlExito(mensaje) : ''}
    <div class="px-6 pb-4"><p class="text-13 text-texto-secundario">${pagada ? 'Total pagado' : 'Total a pagar'}</p><p class="text-3xl font-semibold tabular-nums">${dinero(pagada ? d.total : d.totalPendiente)}</p></div>
    <dl class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1.5 px-6 text-sm tabular-nums">
      ${par(`Año completo (${completos.length})`, dinero(suma(completos)))}${par(`Proporcional (${parciales.length})`, dinero(suma(parciales)))}${par('ISSS, AFP y renta', dinero(0))}
    </dl>
    <div class="separa"></div>
    <ul class="flex list-disc flex-col gap-2 px-6 pl-10 text-sm text-texto-secundario">
      <li>Es un pago aparte de la planilla de la quincena.</li>
      ${temprano ? `<li>Hasta el ${fechaLarga(d.corte)} es una proyección: cambia si cambia un sueldo o sale alguien.</li>` : ''}
      <li>Quien salió del salón lo cobra en su liquidación, que no se calcula aquí.</li>
    </ul>
    ${sobreExento.length ? `<div class="mx-6 mt-4">${aviso('aviso-aviso', 'advertencia', `Pasa de dos salarios mínimos (${dinero(AGUINALDO_EXENTO)}): revise si el excedente lleva renta para ${sobreExento.map((e) => e.nombre).join(', ')}.`)}</div>` : ''}
    <form id="form-pago" class="mt-auto flex flex-col gap-3 px-6 pt-6 pb-6" novalidate>
      <div id="cierre-error" class="aviso aviso-error hidden" role="alert"></div>
      ${pagada || !aplican.length ? '' : temprano ? `<button type="button" class="btn btn-primario" disabled>Marcar como pagado</button><p class="text-13 text-texto-secundario">Se habilita el ${fechaLarga(d.pagoDesde)}.</p>` : `
        ${campo({ nombre: 'fechaPago', columna: 'fecha_pago', etiqueta: 'Fecha de pago', obligatorio: true, control: entrada('fechaPago', HOY, `type="date" min="${d.pagoDesde}" max="${HOY}"`) })}
        <button type="submit" class="btn btn-primario">Marcar como pagado</button>`}
    </form>`;
  $('form-pago').addEventListener('submit', (e) => { e.preventDefault(); pagarActual(e.currentTarget); });
}

async function pagarActual(form) {
  const d = estado.datos;
  const fechaPago = form.elements.fechaPago.value;
  mostrarErrores(form, fechaPago ? {} : { fechaPago: 'Elija la fecha de pago.' });
  if (!fechaPago || !confirm(`¿Marcar como pagado por ${dinero(d.totalPendiente)}? No se puede deshacer desde aquí.`)) return;
  const boton = form.querySelector('[type="submit"]');
  boton.disabled = true;
  try {
    estado.datos = await pagar({ tipo: d.tipo, anio: d.anio, fechaPago, total: d.totalPendiente });
    pintar();
    mostrarPago('Marcado como pagado. Ya puede imprimir los comprobantes.');
  } catch (error) {
    boton.disabled = false;
    if (error.detalle?.campos) mostrarErrores(form, error.detalle.campos);
    errorCierre(error.message);
  }
}

// --- Excel -----------------------------------------------------------------------

function descargarExcel() {
  const d = estado.datos;
  const periodo = esQuincena() ? `Del ${tituloQuincena(d)}${d.estado === 'CERRADA' ? '' : ' (sin cerrar)'}` : `Año ${d.anio}`;
  const conTotales = (columnas, filas) => [columnas, ...filas, columnas.map((_, i) => (i === 0 ? 'Totales' : filas.every((f) => typeof f[i] === 'number') && !SIN_SUMA.includes(columnas[i]) ? Math.round(filas.reduce((s, f) => s + f[i], 0) * 100) / 100 : ''))];
  const SIN_SUMA = ['Días', 'Salario mensual', 'Días contados'];
  const hojas = {
    comisiones: ['Comisiones', ['Empleada', 'Servicios sin IVA', 'Comisión por servicios', 'Productos', 'Comisión por productos', 'Total'],
      () => d.empleados.map((e) => [e.nombre, e.serviciosSinIva, e.comisionServicios, e.productosVendidos, e.comisionProductos, e.comisiones]), [32, 16, 16, 12, 16, 14]],
    planilla: ['Planilla', ['Empleada', 'Días', 'Salario', 'Vacación', 'Comisiones', 'Devengado', 'ISSS', 'AFP', 'Administradora', 'Renta', 'Otros descuentos', 'Líquido', 'Ajuste'],
      () => d.empleados.map((e) => [e.nombre, e.diasTrabajados, e.salario, e.vacacion, e.comisiones, e.devengado, e.isss, e.afp, e.afpAdministradora ?? '', e.renta, e.otrosDescuentos, e.liquido, e.ajuste?.motivo ?? '']), [32, 7, 12, 12, 12, 12, 11, 11, 15, 11, 12, 12, 30]],
  };
  const prestacion = [ES_AGUINALDO() ? 'Aguinaldo' : 'Quincena 25', ['Empleada', 'Ingreso', 'Salario mensual', 'Días contados', 'Cálculo', 'Monto', 'Pagado el'],
    () => d.empleados.map((e) => [e.nombre, e.fechaIngreso, e.sueldoBaseMensual, e.diasComputados, calculoPrestacion(e), e.monto, e.fechaPago ?? '']), [32, 12, 14, 10, 34, 12, 12]];
  const [titulo, columnas, filas, anchos] = hojas[estado.vista] ?? prestacion;
  descargar(`${titulo.toLowerCase().replace(' ', '-')}-${esQuincena() ? d.inicio : d.anio}.xlsx`, crearXlsx(conTotales(columnas, filas()), {
    hoja: titulo, anchos, totales: true, titulo: titulo === 'Planilla' ? 'Planilla de sueldos' : titulo, subtitulo: [...lineasNegocio(d.emisor), `${periodo} · montos en dólares (US$)`], enteros: ['Días', 'Productos', 'Días contados'],
  }));
}

// --- Eventos -----------------------------------------------------------------------

const soloAviso = (html) => { $('principal').innerHTML = `<div class="p-4 sm:px-8 sm:py-6"><div class="aviso aviso-info max-w-xl">${html}</div></div>`; };

if (sesion && !ROLES.includes(sesion.usuario.rol)) {
  soloAviso(`${icono('candado')}<p><b class="block font-semibold">Las comisiones y la planilla son de la administradora, la contadora y el auditor.</b>Si necesita un dato, pídaselo a la administradora.</p>`);
} else if (sesion && !PLANILLA_LISTA) {
  soloAviso(`${icono('info')}<p><b class="block font-semibold">Comisiones y planilla está en construcción.</b>Estará disponible cuando el sistema la publique.</p>`);
} else if (sesion) {
  const params = new URLSearchParams(location.search);
  if (VISTAS.some(([v]) => v === params.get('vista'))) estado.vista = params.get('vista');
  if (/^\d+$/.test(params.get('empleado') ?? '')) estado.empleadoPedido = params.get('empleado');
  if (/^\d{4}-\d{2}-(01|16)$/.test(params.get('inicio') ?? '') && params.get('inicio') <= HOY) estado.inicio = params.get('inicio');
  const anioInicial = () => (ES_AGUINALDO() || HOY.slice(5) <= '01-25' ? ANIO : ANIO + 1); // pasado el 25 de enero, la Quincena 25 que viene
  if (!esQuincena()) estado.anio = /^20\d{2}$/.test(params.get('anio') ?? '') && Number(params.get('anio')) <= ANIO + 1 ? Number(params.get('anio')) : anioInicial();

  $('anterior').innerHTML = icono('izquierda');
  $('siguiente').innerHTML = icono('derecha');
  $('vistas').innerHTML = VISTAS.map(([v, texto]) => `<button type="button" data-vista="${v}" class="whitespace-nowrap">${texto}</button>`).join('');

  const ir = (cambio) => {
    if (!sePuedeSalir()) return;
    estado.formularioSucio = false;
    panel.cerrar();
    cambio();
    cargar();
  };
  const mover = (sentido) => ir(() => {
    if (esQuincena()) estado.inicio = (sentido > 0 ? quincenaSiguiente : quincenaAnterior)(quincenaDe(estado.inicio || HOY)).inicio;
    else estado.anio += sentido;
  });
  $('anterior').addEventListener('click', () => mover(-1));
  $('siguiente').addEventListener('click', () => mover(1));
  $('vistas').addEventListener('click', (e) => {
    const vista = e.target.closest('[data-vista]')?.dataset.vista;
    if (vista && vista !== estado.vista) ir(() => { estado.vista = vista; estado.anio = anioInicial(); });
  });

  $('acciones').addEventListener('click', (e) => {
    const id = e.target.closest('button')?.id;
    if (id === 'excel') descargarExcel();
    else if (id === 'recibos') window.open(`recibos-imprimir.html?${parametros()}`, '_blank');
    else if (id === 'ver-cierre' && sePuedeSalir()) { mostrarResumen(); panel.abrir(e.target.closest('button')); panel.enfocarTitulo(); }
  });

  $('contenido').addEventListener('click', (e) => {
    const fila = e.target.closest('[data-fila]');
    if (!fila || !esQuincena() || !sePuedeSalir()) return;
    estado.formularioSucio = false;
    estado.idSeleccionado = Number(fila.dataset.fila);
    marcarFila();
    const empleada = estado.datos.empleados.find((x) => x.idEmpleado === estado.idSeleccionado);
    panel.abrir(fila.querySelector('button'));
    if (estado.vista === 'comisiones') mostrarComisiones(empleada);
    else mostrarLinea(empleada);
  });

  panelEl.addEventListener('click', (e) => {
    const boton = e.target.closest('button');
    if (boton?.dataset.ir) ir(() => { estado.inicio = boton.dataset.ir; });
    else if (boton?.dataset.accion === 'cerrar-quincena') cerrarActual(boton);
    else if (boton?.dataset.accion === 'cerrar') { panel.cerrar(); if (!estado.formularioSucio) mostrarResumen(); }
  });

  cargar();
}
