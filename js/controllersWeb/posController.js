/**
 * posController.js — Ligia Manzano Salón
 * Punto de venta: abrir y cerrar caja, armar el ticket (servicios y productos), elegir factura o crédito fiscal,
 * cobrar con una o varias formas de pago y ver el documento emitido.
 * Los cálculos están en utils/venta.js y la API en services/ventasService.js; aquí solo se arma la pantalla.
 *
 * URL: pos.html?idCliente=5 (abre la venta con ese cliente; lo usa Clientes → "Nueva venta")
 *      pos.html?idCita=12   (carga la clienta, los servicios y las estilistas de la cita; lo usa Agenda → "Cobrar cita").
 *      Al cobrar con idCita la API deja la cita ATENDIDA y ligada a la venta.
 */
import { DATOS_PRUEBA, PROMOCIONES_LISTAS } from '../config.js';
import { montarLayout } from '../utils/layout.js';
import { icono } from '../utils/icons.js';
import { escapar, dinero, fechaCorta, fechaHora, fechaIso, iniciales, duracion } from '../utils/formato.js';
import { centavos, sinIva } from '../utils/calculos.js';
import { campo, entrada, aviso, mostrarErrores } from '../utils/formulario.js';
import { calcularVenta, revisarPagos, revisarVenta, textoCierreAutomatico, textoPorContar } from '../utils/venta.js';
import { obtenerCajaActual, abrirCaja, cerrarCaja, listarFormasPago, listarCuentasBanco, cobrarVenta } from '../services/ventasService.js';
import { listarServicios, listarEspecialidades } from '../services/serviciosService.js';
import { aplicarPromociones, cubre, descuentosVenta, faltaParaLlevar, montoManual, promosDelDia, revisarManual, textoTipo } from '../utils/promociones.js';
import { listarPromociones } from '../services/promocionesService.js';
import { listarTodosProductos } from '../services/inventarioService.js';
import { listarClientes, obtenerCliente } from '../services/clientesService.js';
import { listarEmpleados } from '../services/empleadosService.js';
import { obtenerCita } from '../services/agendaService.js';
import { NOMBRE_DTE, ESTADO_DTE } from '../utils/dte.js';

const sesion = montarLayout();
const $ = (id) => document.getElementById(id);
const principal = $('principal');
const dialogo = $('dialogo');

/** Quién cobra (la API también responde 403). */
const ROLES = ['ADMINISTRADOR', 'RECEPCIONISTA'];
const FONDO_MAXIMO = 2000;

/** [clave, texto, código de Hacienda de la forma de pago]. Mixto no es una forma: es una lista de pagos. */
const METODOS = [['efectivo', 'Efectivo', '01'], ['debito', 'Débito', '02'], ['credito', 'Crédito', '03'], ['transferencia', 'Transferencia', '05'], ['mixto', 'Mixto', null]];
const VACIO = { lineas: [], descuentos: [], subtotalSinIva: 0, iva: 0, descuento: 0, total: 0 };

const ENLACE = 'cursor-pointer text-sm font-semibold underline decoration-borde-fuerte underline-offset-2 disabled:cursor-not-allowed disabled:text-texto-deshabilitado';
const SELECTOR = 'h-8 min-w-0 rounded-chico border border-borde-fuerte bg-fondo-superficie px-2 text-sm';
const BOTON_QUITAR = 'ml-auto grid size-8 cursor-pointer place-items-center rounded-chico text-texto-secundario hover:bg-fondo-sutil';

const estado = {
  caja: null, porContar: [], mensaje: null, formas: [], bancos: [], ivaPct: 13,
  servicios: [], productos: [], especialidades: [], empleados: [], promos: [], // promos: las que rigen hoy
  pestana: 'servicios', buscar: '',
  tipoDte: '01', cliente: null, lineas: [], cita: null,
  metodo: 'efectivo', recibido: '', referencia: '', banco: '', pagos: [], pagosVistos: false,
  cobrando: false, cobrada: null, uid: 0, peticionClientes: 0,
};

const sinAcentos = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const forma = (cod) => estado.formas.find((f) => f.codFormaPagoMh === cod);
const formaPorId = (id) => estado.formas.find((f) => f.idFormaPago === Number(id));
const nombreCompleto = (c) => [c.nombre, c.apellido].filter(Boolean).join(' ');
/** Texto de un campo de dinero → número; vacío o inválido → NaN. */
const numero = (t) => (String(t ?? '').trim() === '' ? NaN : Number(t));
const montoValido = (n) => Number.isFinite(n) && n >= 0 && centavos(n) === n;
const horaDe = (iso) => new Date(iso).toLocaleTimeString('es-SV', { hour: 'numeric', minute: '2-digit' });

// --- Cálculos de la venta en pantalla ------------------------------------------

/** Cada línea como la esperan descuentosVenta y calcularVenta. */
const lineasDeCalculo = () => estado.lineas.map((l) => ({ ...l.articulo, precioUnitario: l.precio, base: l.base, cantidad: l.cantidad, manual: l.manual }));

/** Totales con calcularVenta, más `descuentos`: la promoción y el descuento a mano de cada línea. */
function calc() {
  if (!estado.lineas.length) return VACIO;
  const lineas = lineasDeCalculo();
  let descuentos = descuentosVenta(lineas, estado.promos);
  // Un descuento en dólares que ya no cabe (bajó la cantidad o entró una promoción) se quita y se avisa en su línea
  estado.lineas.forEach((l, i) => {
    if (!l.manual || !revisarManual(l.manual, descuentos[i].neto).valor) return;
    l.manual = null;
    lineas[i].manual = null;
    l.aviso = 'Se quitó el descuento: era mayor que lo que vale la línea.';
    descuentos = descuentosVenta(lineas, estado.promos);
  });
  return { ...calcularVenta({ tipoDte: estado.tipoDte, ivaPct: estado.ivaPct, lineas: lineas.map((l, i) => ({ ...l, descuento: descuentos[i].descuento })) }), descuentos };
}

const lineasParaRevisar = () => estado.lineas.map((l) => ({ ...l.articulo, idEmpleado: l.idEmpleado }));
const revisar = () => revisarVenta({ tipoDte: estado.tipoDte, cliente: estado.cliente, lineas: lineasParaRevisar() });

/** Con una sola cuenta bancaria no hay nada que elegir: va esa. */
const bancoUnico = () => (estado.bancos.length === 1 ? estado.bancos[0].codigoCuenta : null);

/** Los pagos tal como los espera revisarPagos: uno por el total, o la lista del pago mixto. */
function pagosActuales(total) {
  if (estado.metodo === 'mixto') {
    return estado.pagos.map((p) => ({
      idFormaPago: Number(p.idFormaPago), monto: p.monto === '' ? 0 : Number(p.monto), referencia: p.referencia, codigoCuentaBanco: p.banco || bancoUnico(),
      montoRecibido: formaPorId(p.idFormaPago)?.codFormaPagoMh === '01' ? p.recibido : null,
    }));
  }
  const f = forma(METODOS.find((m) => m[0] === estado.metodo)[2]);
  if (!f) return [];
  return [{ idFormaPago: f.idFormaPago, monto: total, referencia: estado.referencia, codigoCuentaBanco: estado.banco || bancoUnico(), montoRecibido: f.codFormaPagoMh === '01' ? estado.recibido : null }];
}

function estadoCobro() {
  const c = calc();
  const pagos = pagosActuales(c.total);
  const pg = revisarPagos(c.total, pagos, estado.formas, estado.bancos);
  const { campos } = revisar();
  const listo = !Object.keys(campos).length && pg.falta === 0 && !Object.keys(pg.errores).length && !estado.cobrando;
  return { c, pagos, pg, campos, listo };
}

// --- Vistas ----------------------------------------------------------------------

function pintar() {
  if (estado.cobrada) vaciarVenta(); // cambió la caja con la venta ya cobrada en pantalla: que no quede lista para cobrarse otra vez
  if (!estado.caja) return pintarAbrirCaja();
  pintarVenta();
}

/** Lo último que pasó con la caja y un aviso por cada caja que se cerró sola y nadie ha contado. */
function pintarAvisosCaja() {
  const m = estado.mensaje;
  $('avisos-caja').innerHTML = (m ? aviso(m.clase, m.icono, m.texto) : '') + estado.porContar.map((c) => {
    const t = textoPorContar(c);
    return `<div class="aviso aviso-aviso flex-wrap items-center" role="status">${icono('advertencia')}
      <p class="min-w-0 flex-1 basis-56"><b class="font-semibold">${t.titulo}.</b> ${t.detalle}${estado.caja ? '' : ' Cuéntelo antes de abrir la caja nueva, para no mezclar el dinero.'}</p>
      <button type="button" class="btn btn-secundario h-9 px-3 text-sm" data-accion="contar-caja" data-id="${c.idCaja}">Contar efectivo</button></div>`;
  }).join('');
  estado.mensaje = null;
}

function pintarAbrirCaja() {
  principal.innerHTML = `
    <section class="mx-auto flex w-full max-w-md flex-col gap-4 p-4 sm:px-8 sm:py-10" aria-label="Abrir caja">
      <div id="avisos-caja" class="flex flex-col gap-3 empty:hidden"></div>
      <form id="form-caja" data-ayuda="abrir-la-caja" class="tarjeta flex flex-col gap-4 rounded-grande p-6" novalidate>
        <div><h2 class="text-xl">Abrir caja</h2>
        <p class="text-sm text-texto-secundario">Cuente el efectivo que queda en la caja para empezar. Sin caja abierta no se puede cobrar.</p></div>
        <div id="error-caja" class="aviso aviso-error hidden" role="alert"></div>
        ${estado.cerradoHoy ? aviso('aviso-aviso', 'advertencia', 'Hoy el salón está cerrado según su horario. Abra la caja solo si van a atender hoy.') : ''}
        ${campo({ nombre: 'fondoInicial', columna: 'fondo_inicial', etiqueta: 'Fondo inicial', obligatorio: true, ayuda: 'Puede ser $0.00. Dos decimales como máximo.',
          control: `<span class="text-texto-secundario" aria-hidden="true">$</span>${entrada('fondoInicial', '', 'type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00" aria-describedby="ayuda-fondoInicial"')}` })}
        <button type="submit" class="btn btn-primario btn-grande">${estado.cerradoHoy ? 'Abrir caja de todas formas' : 'Abrir caja'}</button>
      </form>
    </section>`;
  pintarAvisosCaja();
  (principal.querySelector('[data-accion="contar-caja"]') ?? $('f-fondoInicial')).focus();
}

function pintarVenta() {
  const { abiertaEn, cierreAutomatico } = estado.caja;
  const cierre = textoCierreAutomatico(cierreAutomatico);
  const vieja = fechaIso(abiertaEn) < fechaIso(); // quedó abierta de otro día: se avisa igual que en Inicio
  principal.innerHTML = `
    <div class="flex flex-wrap items-center gap-3 border-b border-borde-default bg-fondo-superficie px-4 py-2 sm:px-8">
      <p class="flex items-center gap-2 text-15 text-texto-secundario"><span class="size-2 shrink-0 rounded-full ${vieja ? 'bg-rojo-600' : 'bg-estado-exito'}" aria-hidden="true"></span><span>${vieja ? `Caja abierta desde el ${fechaCorta(abiertaEn)}, ${horaDe(abiertaEn)} <b class="font-semibold text-estado-error">Ciérrela antes de seguir vendiendo.</b>` : `Caja abierta desde las ${horaDe(abiertaEn)}${cierre ? ` · ${cierre}` : ''}`}</span></p>
      <button type="button" class="btn btn-secundario ml-auto h-9 px-3 text-sm" data-accion="cerrar-caja">Cerrar caja</button>
    </div>
    <div id="avisos-caja" class="flex flex-col gap-3 px-4 pt-4 empty:hidden sm:px-8"></div>
    <div class="grid min-h-0 flex-1 xl:grid-cols-[minmax(0,1fr)_448px] xl:grid-rows-[minmax(0,1fr)]">
      <section id="catalogo" class="flex min-h-0 min-w-0 flex-col gap-3 p-4 sm:px-8 sm:py-5" aria-label="Catálogo">
        <div id="pestanas" class="segmento self-start" role="tablist" aria-label="Catálogo"></div>
        <label class="campo-caja h-11 min-h-0">${icono('buscar')}
          <span class="sr-only">Buscar en el catálogo</span>
          <input id="buscar" type="search" autocomplete="off" placeholder="Buscar servicio, producto o código" value="${escapar(estado.buscar)}">
          <kbd class="rounded-[4px] border border-borde-default px-1.5 text-xs text-texto-secundario max-sm:hidden" aria-hidden="true">F2</kbd>
        </label>
        <!-- -m-1 p-1: el scroll recorta lo que sale de la caja; sin ese margen se cortaba el anillo de la tarjeta elegida y el del foco -->
        <div id="grilla" class="-m-1 grid min-h-48 grid-cols-2 content-start gap-3 overflow-y-auto p-1 sm:grid-cols-3 xl:min-h-0 xl:flex-1"></div>
        <p class="text-sm text-texto-secundario">Los precios incluyen IVA.</p>
      </section>
      <form id="form-venta" data-ayuda="cobrar-una-venta" class="flex min-h-0 flex-col overflow-y-auto border-t border-borde-default bg-fondo-superficie xl:border-t-0 xl:border-l" aria-label="Venta actual" novalidate>
        ${plantillaTicket()}
      </form>
    </div>`;
  pintarAvisosCaja();
  refrescar();
  pintarCliente();
  pintarErrores();
}

function plantillaTicket() {
  return `
    <div class="flex items-baseline gap-3 px-4 pt-4 pb-3 sm:px-6"><h2 class="text-xl">Venta</h2><span id="t-nota" class="text-sm text-texto-secundario"></span></div>
    <div id="t-tipo" class="mx-4 grid grid-cols-2 gap-1 rounded-medio bg-fondo-app p-1 sm:mx-6" role="group" aria-label="Documento"></div>
    <div id="t-cliente" class="px-4 pt-3 sm:px-6"></div>
    <!-- min-h-32 también en xl: con la ventana baja, las líneas no se aplastan; el formulario entero hace scroll -->
    <ul id="t-lineas" class="min-h-32 flex-1 overflow-y-auto px-4 sm:px-6"></ul>
    <div id="t-totales" class="border-t border-borde-default px-4 pt-3 sm:px-6" aria-live="polite"></div>
    <div class="flex flex-col gap-3 px-4 pt-3 pb-4 sm:px-6">
      <div id="t-pago" class="flex flex-col gap-3"></div>
      <div id="aviso-api" aria-live="assertive"></div>
      <button type="button" id="btn-cobrar" class="btn btn-primario btn-grande w-full" data-accion="cobrar"></button>
    </div>`;
}

/** Todo lo que depende de las líneas, el documento o el total. */
function refrescar() {
  pintarPestanas();
  pintarGrilla();
  pintarTipo();
  pintarLineas();
  pintarTotales();
  pintarPago();
  actualizarCobro();
}

// --- Catálogo --------------------------------------------------------------------

function pintarPestanas() {
  const tab = (clave, texto, n) => `<button type="button" role="tab" data-accion="pestana" data-pestana="${clave}" aria-selected="${estado.pestana === clave}" class="aria-selected:bg-fondo-superficie aria-selected:text-texto-principal aria-selected:shadow-sm">${texto} <span class="font-normal tabular-nums">${n}</span></button>`;
  $('pestanas').innerHTML = tab('servicios', 'Servicios', estado.servicios.length) + tab('productos', 'Productos', estado.productos.length);
}

/** Lo que identifica al artículo ante una promoción. */
const articuloDe = (x) => (x.idServicio ? { idServicio: x.idServicio, idEspecialidad: x.idEspecialidad } : { idProducto: x.idProducto, idMarca: x.idMarca });

const textoPildora = (p) => (p.tipo === 'PRECIO_ESPECIAL' ? 'Precio especial' : textoTipo(p));

/** Precio de la ficha con la promoción de hoy que más baja, y sus píldoras. La del 2x1 pasa de ámbar a verde cuando ya se completó. */
function fichaPromo(x, precio, enVenta) {
  const articulo = articuloDe(x);
  const [{ promo, descuento }] = aplicarPromociones([{ ...articulo, precioUnitario: precio, cantidad: 1 }], estado.promos);
  const lleva = estado.promos.find((p) => p.tipo === 'LLEVA_PAGA' && cubre(p, articulo));
  const pildora = (p, lista) => `<span class="promo-pildora ${lista ? 'promo-lista' : 'promo-falta'}">${icono('promociones', 'size-3.5')}${textoPildora(p)}</span>`;
  return {
    pildoras: promo || lleva ? `<span class="flex flex-wrap gap-1">${promo ? pildora(promo, true) : ''}${lleva ? pildora(lleva, enVenta >= lleva.lleva) : ''}</span>` : '',
    precio: `<span class="font-semibold tabular-nums">${x.precioDesde ? 'Desde ' : ''}${descuento ? `<s class="font-normal text-texto-secundario"><span class="sr-only">Antes </span>${dinero(precio)}</s> ` : ''}${dinero(precio - descuento)}</span>`,
  };
}

const enTicket = (tipo, id) => estado.lineas.filter((l) => l.tipo === tipo && l.id === id).reduce((s, l) => s + l.cantidad, 0);

function pintarGrilla() {
  const servicios = estado.pestana === 'servicios';
  const texto = sinAcentos(estado.buscar.trim());
  const items = (servicios ? estado.servicios : estado.productos)
    .filter((x) => !texto || sinAcentos(`${servicios ? x.nombreServicio : x.nombreProducto} ${x.codigo ?? ''}`).includes(texto));
  $('grilla').innerHTML = items.map((x) => {
    const id = servicios ? x.idServicio : x.idProducto;
    const n = enTicket(servicios ? 'servicio' : 'producto', id);
    const agotado = !servicios && x.existencia - n <= 0;
    let pie = '';
    if (servicios) pie = `<span class="text-sm text-texto-secundario">${duracion(x.duracionMin)}</span>`;
    else if (x.existencia <= 0) pie = '<span class="text-sm font-semibold text-estado-error">Agotado</span>';
    else if (x.existencia < x.stockMinimo) pie = `<span class="text-sm font-semibold text-estado-aviso">${x.existencia === 1 ? 'Queda 1' : `Quedan ${x.existencia}`}</span>`;
    else pie = `<span class="text-sm text-texto-secundario">${x.existencia} en stock</span>`;
    const promo = fichaPromo(x, servicios ? x.precio : x.precioVenta, n);
    return `<button type="button" data-accion="agregar" data-id="${id}" ${agotado ? 'disabled' : ''}
      class="relative flex min-h-24 cursor-pointer flex-col gap-1 rounded-medio border bg-fondo-superficie p-4 text-left hover:bg-fondo-sutil disabled:cursor-not-allowed disabled:bg-fondo-sutil disabled:text-texto-deshabilitado ${n ? 'border-neutro-900 ring-1 ring-neutro-900' : 'border-borde-default'}">
      <b class="pr-8 text-15 leading-snug font-semibold">${escapar(servicios ? x.nombreServicio : x.nombreProducto)}</b>
      ${n ? `<span class="absolute top-3 right-3 grid h-6 min-w-6 place-items-center rounded-full bg-neutro-900 px-1.5 text-xs font-semibold text-texto-sobre-oscuro" aria-label="${n} en la venta">${n}</span>` : ''}
      ${promo.pildoras}
      <span class="mt-auto flex flex-wrap items-baseline justify-between gap-x-2">${promo.precio}${pie}</span>
    </button>`;
  }).join('') || `<p class="col-span-full py-8 text-center text-texto-secundario">${texto ? 'Nada coincide con su búsqueda.' : `No hay ${servicios ? 'servicios' : 'productos'} para vender.`}</p>`;
}

/** Empleadas que pueden aparecer en "Realizó" (con la especialidad del servicio) o "Vendió" (todas las activas). */
function opcionesEmpleado(servicio) {
  const esp = servicio && estado.especialidades.find((e) => e.idEspecialidad === servicio.idEspecialidad);
  return esp ? esp.empleados.map((e) => ({ id: e.idEmpleado, nombre: e.nombreCompleto })) : estado.empleados;
}

function agregar(id) {
  const servicio = estado.pestana === 'servicios';
  const origen = servicio ? estado.servicios.find((s) => s.idServicio === id) : estado.productos.find((p) => p.idProducto === id);
  if (!origen) return;
  const previa = estado.lineas.find((l) => !servicio && l.tipo === 'producto' && l.id === id);
  if (previa) {
    if (previa.cantidad < previa.existencia) previa.cantidad += 1;
    previa.aviso = '';
  } else {
    estado.lineas.push(nuevaLinea(origen, servicio, estado.lineas.at(-1)?.idEmpleado));
  }
  refrescar();
}

/** Línea del ticket. Propone la empleada `sugerida` si puede hacerlo (la anterior del ticket, o la de la cita). */
function nuevaLinea(origen, servicio, sugerida) {
  const opciones = opcionesEmpleado(servicio ? origen : null);
  const precio = servicio ? origen.precio : origen.precioVenta;
  return {
    uid: ++estado.uid, tipo: servicio ? 'servicio' : 'producto', id: servicio ? origen.idServicio : origen.idProducto, cantidad: 1, precio, base: precio, aviso: '', articulo: articuloDe(origen), manual: null,
    nombre: servicio ? origen.nombreServicio : origen.nombreProducto, desde: servicio && origen.precioDesde, duracionMin: origen.duracionMin,
    existencia: servicio ? null : origen.existencia, opciones,
    idEmpleado: opciones.length === 1 ? opciones[0].id : (opciones.some((o) => o.id === sugerida) ? sugerida : ''),
  };
}

/** Agenda → "Cobrar cita": arma el ticket con la clienta y los servicios de la cita, con el precio de hoy del catálogo. */
async function cargarCita(idCita) {
  const cita = await obtenerCita(idCita);
  if (cita.idVenta || !['AGENDADA', 'EN_CURSO'].includes(cita.estado)) {
    estado.mensajeVenta = cita.idVenta ? 'Esa cita ya está cobrada.' : 'Esa cita ya no se puede cobrar (está cancelada o no se presentó).';
    return;
  }
  estado.cita = cita;
  estado.cliente = await obtenerCliente(cita.cliente.idCliente).catch(() => null);
  for (const s of cita.servicios) {
    const origen = estado.servicios.find((x) => x.idServicio === s.idServicio);
    if (origen) estado.lineas.push(nuevaLinea(origen, true, s.idEmpleado));
  }
}

// --- Ticket ----------------------------------------------------------------------

function pintarTipo() {
  const boton = (tipo, texto) => `<button type="button" data-accion="tipo" data-tipo="${tipo}" aria-pressed="${estado.tipoDte === tipo}"
    class="h-8 cursor-pointer rounded-chico text-sm font-semibold text-texto-secundario aria-pressed:bg-fondo-superficie aria-pressed:text-texto-principal aria-pressed:shadow-sm">${texto}</button>`;
  $('t-tipo').innerHTML = boton('01', 'Factura') + boton('03', 'Crédito fiscal');
}

function pintarCliente() {
  const c = estado.cliente;
  const ccf = estado.tipoDte === '03';
  if (!c) {
    $('t-cliente').innerHTML = `
      <label class="campo-caja h-10 min-h-0">${icono('buscar')}
        <span class="sr-only">Buscar cliente por nombre o NIT</span>
        <input id="buscar-cliente" name="cliente" type="search" autocomplete="off" placeholder="Cliente: nombre o NIT" aria-describedby="ayuda-cliente error-cliente">
      </label>
      <ul id="resultados-cliente" class="mt-1 flex flex-col"></ul>
      <p class="mt-1 text-13 text-texto-secundario" id="ayuda-cliente">${ccf ? 'Obligatorio en crédito fiscal: debe tener NIT y NRC.' : 'Sin cliente se emite a consumidor final.'}</p>
      <p class="campo-error hidden" id="error-cliente"></p>`;
  } else {
    const nombre = ccf && c.razonSocial ? c.razonSocial : nombreCompleto(c);
    const detalle = ccf
      ? (c.nit && c.nrc ? `NIT ${escapar(c.nit)} · NRC ${escapar(c.nrc)}` : 'Sin NIT o NRC')
      : 'Factura a nombre del cliente';
    $('t-cliente').innerHTML = `
      <div class="flex items-center gap-3 rounded-medio border border-borde-default px-3 py-2">
        <span class="grid size-9 shrink-0 place-items-center rounded-full bg-fondo-app text-sm font-semibold" aria-hidden="true">${escapar(iniciales(nombre))}</span>
        <span class="min-w-0 flex-1 leading-snug"><b class="block truncate text-15 font-semibold">${escapar(nombre)}</b><span class="text-sm text-texto-secundario">${detalle}</span></span>
        <button type="button" name="cliente" class="${ENLACE}" data-accion="cliente-quitar" aria-describedby="error-cliente">Cambiar</button>
      </div>
      <p class="campo-error hidden" id="error-cliente"></p>`;
  }
}

/**
 * Debajo del nombre, en verde lo ya rebajado (la promoción que se aplicó sola y el descuento a mano) y en ámbar las unidades que
 * faltan para el 2x1, con el botón que las agrega.
 * @param {number} rebajado todo lo que baja la línea, en la base del documento (sin IVA en crédito fiscal)
 * @param {number|null} unidades las del artículo en toda la venta; null si no es su última línea (el aviso sale una sola vez)
 */
function htmlDescuentos(l, d, rebajado, unidades) {
  const linea = (clase, texto, extra) => `<div class="promo-linea ${clase}">${icono('promociones', 'size-4 shrink-0')}<span class="min-w-0 flex-1">${texto}</span>${extra}</div>`;
  const monto = (n) => `<b class="shrink-0 font-semibold tabular-nums">−${dinero(n)}</b>`;
  const dePromo = estado.tipoDte === '03' ? sinIva(d.dePromocion, estado.ivaPct) : d.dePromocion;
  const falta = unidades && faltaParaLlevar(l.articulo, unidades, estado.promos);
  let pendiente = '';
  if (falta) {
    const cual = `<b class="font-semibold">${textoTipo(falta.promo)}</b>`;
    const aplicada = d.promo?.tipo === 'LLEVA_PAGA';
    const alcanza = l.existencia === null || l.cantidad + falta.faltan <= l.existencia;
    pendiente = alcanza
      ? linea('promo-falta pr-1', `${falta.faltan === 1 ? 'Falta 1' : `Faltan ${falta.faltan}`} para ${aplicada ? 'otro' : 'el'} ${cual}`, `<button type="button" data-accion="completar-promo" data-uid="${l.uid}" class="h-8 shrink-0 cursor-pointer rounded-chico border border-aviso-300 bg-fondo-superficie px-3 font-semibold text-texto-principal hover:bg-fondo-sutil" aria-label="Agregar ${falta.faltan} de ${escapar(l.nombre)} para el ${textoTipo(falta.promo)}">Agregar ${falta.faltan}</button>`)
      : aplicada ? '' : linea('promo-falta', `Tiene ${cual}, pero no alcanza la existencia.`, '');
  }
  return (d.promo ? linea('promo-lista', `<b class="font-semibold">${textoPildora(d.promo)}</b> aplicado · ${escapar(d.promo.nombre)}`, monto(dePromo)) : '')
    + (l.manual ? linea('promo-lista', `<b class="font-semibold">Descuento ${l.manual.tipo === 'PORCENTAJE' ? `${l.manual.valor} %` : dinero(l.manual.valor)}</b> · ${escapar(l.manual.motivo)}`, monto(rebajado - (d.promo ? dePromo : 0))) : '')
    + pendiente;
}

function pintarLineas() {
  const c = calc();
  const ccf = estado.tipoDte === '03';
  $('t-nota').textContent = estado.cita ? `Cita de las ${horaDe(estado.cita.inicio)}` : (estado.lineas.length ? '' : 'Toque un servicio o producto para agregarlo');
  const unidades = (l, i) => (estado.lineas.some((x, j) => j > i && x.tipo === l.tipo && x.id === l.id) ? null : enTicket(l.tipo, l.id));
  $('t-lineas').innerHTML = estado.lineas.map((l, i) => {
    const f = c.lineas[i];
    const unidad = ccf ? `${dinero(sinIva(l.precio, estado.ivaPct))} c/u sin IVA` : `${dinero(l.precio)} c/u`;
    const tipo = l.tipo === 'servicio'
      ? `Servicio · ${ccf ? unidad : (l.desde ? 'precio desde' : duracion(l.duracionMin))}`
      : `Producto · ${unidad}`;
    const cantidad = l.tipo === 'producto' ? `
      <span class="inline-flex h-8 items-center rounded-chico border border-borde-fuerte" role="group" aria-label="Cantidad de ${escapar(l.nombre)}">
        <button type="button" data-accion="menos" data-uid="${l.uid}" class="grid size-8 cursor-pointer place-items-center" aria-label="Quitar una unidad de ${escapar(l.nombre)}"><span aria-hidden="true">−</span></button>
        <span class="min-w-7 text-center text-15 font-semibold tabular-nums">${l.cantidad}</span>
        <button type="button" data-accion="mas" data-uid="${l.uid}" class="grid size-8 cursor-pointer place-items-center disabled:cursor-not-allowed disabled:text-texto-deshabilitado" aria-label="Agregar una unidad de ${escapar(l.nombre)}" ${l.cantidad >= l.existencia ? 'disabled' : ''}>${icono('mas', 'size-4')}</button>
      </span>` : '';
    const precio = l.desde ? `
      <label class="flex items-center gap-1 text-sm"><span class="text-texto-secundario">Precio con IVA</span>
        <input type="number" inputmode="decimal" min="${l.base}" step="0.01" value="${l.precio}" data-campo-linea="precio" data-uid="${l.uid}" class="${SELECTOR} w-20 text-right tabular-nums" aria-label="Precio de ${escapar(l.nombre)} con IVA, desde ${dinero(l.base)}"></label>` : '';
    return `<li class="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-2 border-b border-borde-default py-3">
      <span class="text-15 leading-snug font-semibold">${escapar(l.nombre)}<span class="block text-xs font-medium text-texto-secundario">${tipo} · <button type="button" class="${ENLACE} py-1" data-accion="descuento" data-uid="${l.uid}" aria-label="${l.manual ? 'Cambiar' : 'Agregar'} descuento de ${escapar(l.nombre)}">${l.manual ? 'Cambiar' : 'Agregar'} descuento</button></span></span>
      <span class="text-right text-15 font-semibold tabular-nums">${f.descuento ? `<s class="block text-13 font-normal text-texto-secundario"><span class="sr-only">Antes </span>${dinero(f.bruto)}</s>` : ''}${dinero(f.bruto - f.descuento)}</span>
      ${htmlDescuentos(l, c.descuentos[i], f.descuento, unidades(l, i))}
      <span class="col-span-full flex items-start gap-2"><span class="flex min-w-0 flex-1 flex-wrap items-center gap-2">
        ${cantidad}${precio}
        <label class="flex min-w-0 flex-1 basis-36 items-center gap-1 text-sm"><span class="text-texto-secundario">${l.tipo === 'servicio' ? 'Realizó' : 'Vendió'}:</span>
          <select name="empleado-${i}" data-campo-linea="empleado" data-uid="${l.uid}" class="${SELECTOR} w-full max-w-40 min-w-0" aria-describedby="error-empleado-${i}">
            <option value="">Elija…</option>
            ${l.opciones.map((o) => `<option value="${o.id}" ${o.id === l.idEmpleado ? 'selected' : ''}>${escapar(o.nombre)}</option>`).join('')}
          </select></label></span>
        <button type="button" class="${BOTON_QUITAR}" data-accion="quitar" data-uid="${l.uid}" aria-label="Quitar ${escapar(l.nombre)} de la venta">${icono('cerrar', 'size-4')}</button>
      </span>
      <p class="campo-error col-span-full hidden" id="error-empleado-${i}"></p>
      ${l.aviso ? `<p class="col-span-full text-13 font-semibold text-estado-error" role="alert">${escapar(l.aviso)}</p>` : ''}
    </li>`;
  }).join('');
}

function pintarTotales() {
  const c = calc();
  const ccf = estado.tipoDte === '03';
  $('t-totales').innerHTML = `
    <dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-15">
      ${c.descuento ? `<dt class="font-semibold text-estado-exito">Promociones y descuentos${ccf ? ' (sin IVA)' : ''}</dt><dd class="text-right font-semibold text-estado-exito tabular-nums">−${dinero(c.descuento)}</dd>` : ''}
      <dt class="text-texto-secundario">Subtotal sin IVA</dt><dd class="text-right tabular-nums">${dinero(c.subtotalSinIva)}</dd>
      <dt class="text-texto-secundario">IVA ${estado.ivaPct} %</dt><dd class="text-right tabular-nums">${dinero(c.iva)}</dd>
      <dt class="pt-1 text-2xl leading-tight font-semibold">Total</dt><dd class="pt-1 text-right text-2xl leading-tight font-semibold tabular-nums">${dinero(c.total)}</dd>
    </dl>`;
}

// --- Pago ------------------------------------------------------------------------

function campoPago(i, etiqueta, k, valor, extra = '', placeholder = '') {
  return `<div class="min-w-0"><label class="mb-1 block text-sm text-texto-secundario" for="f-pago-${i}-${k}">${etiqueta}</label>
    <div class="campo-caja h-10 min-h-0"><input id="f-pago-${i}-${k}" ${k === 'monto' || estado.metodo !== 'mixto' ? `name="pago-${i}"` : ''} data-k="${k}" data-i="${i}" value="${escapar(valor)}" placeholder="${placeholder}" ${extra}></div>
    ${k === 'monto' || estado.metodo !== 'mixto' ? `<p class="campo-error hidden" id="error-pago-${i}"></p>` : ''}</div>`;
}
const NUM = 'type="number" inputmode="decimal" min="0" step="0.01"';

/** El banco del voucher (tarjeta) o el que recibe la transferencia: una de las cuentas del catálogo.
 *  Sin lista (production antes de cargar las cuentas), la API rechaza el pago: se avisa en vez de pedirlo. */
function campoBanco(i, f, valor) {
  if (!estado.bancos.length) return '<p class="text-13 text-estado-error">No hay cuentas bancarias configuradas: este pago no se podrá registrar. Avise a la administración.</p>';
  const elegido = valor || bancoUnico();
  return `<div class="min-w-0"><label class="mb-1 block text-sm text-texto-secundario" for="f-pago-${i}-banco">${f.codFormaPagoMh === '05' ? 'Cuenta que recibe la transferencia' : 'Banco del voucher'}</label>
    <select id="f-pago-${i}-banco" data-k="banco" data-i="${i}" class="${SELECTOR} h-10 w-full text-15">
      <option value="">Elegir…</option>${estado.bancos.map((b) => `<option value="${escapar(b.codigoCuenta)}" ${b.codigoCuenta === elegido ? 'selected' : ''}>${escapar(b.nombre)}${b.numero ? ` · ${escapar(b.numero)}` : ''}</option>`).join('')}
    </select></div>`;
}

function pintarPago() {
  const { c } = estadoCobro();
  const botones = METODOS.map(([k, texto, cod]) => `<button type="button" data-accion="metodo" data-metodo="${k}" aria-pressed="${estado.metodo === k}" ${cod && !forma(cod) ? 'disabled' : ''}
    class="h-9 cursor-pointer rounded-chico text-13 font-semibold text-texto-secundario disabled:cursor-not-allowed disabled:text-texto-deshabilitado aria-pressed:bg-fondo-superficie aria-pressed:text-texto-principal aria-pressed:shadow-sm">${texto}</button>`).join('');
  let cuerpo = '';
  if (estado.metodo === 'mixto') {
    cuerpo = `<ul class="flex flex-col gap-1.5" aria-label="Formas de pago">${estado.pagos.map((p, i) => {
      const f = formaPorId(p.idFormaPago);
      return `<li class="grid grid-cols-[minmax(0,1fr)_7rem_2rem] items-center gap-2 rounded-medio border border-borde-default py-2 pr-2 pl-3">
        <select name="forma-${i}" data-forma="${i}" class="${SELECTOR} h-9 font-semibold" aria-label="Forma de pago ${i + 1}">${estado.formas.map((x) => `<option value="${x.idFormaPago}" ${x.idFormaPago === Number(p.idFormaPago) ? 'selected' : ''}>${escapar(x.nombre)}</option>`).join('')}</select>
        <div><label class="sr-only" for="f-pago-${i}-monto">Monto ${i + 1}</label><div class="campo-caja h-9 min-h-0 px-2"><input id="f-pago-${i}-monto" name="pago-${i}" data-k="monto" data-i="${i}" ${NUM} value="${escapar(p.monto)}" class="text-right tabular-nums"></div></div>
        <button type="button" class="${BOTON_QUITAR} ml-0" data-accion="quitar-pago" data-i="${i}" aria-label="Quitar pago ${i + 1} con ${escapar(f?.nombre ?? '')}" ${estado.pagos.length === 1 ? 'disabled' : ''}>${icono('cerrar', 'size-4')}</button>
        <p class="campo-error col-span-full hidden" id="error-pago-${i}"></p>
        ${f?.pideReferencia ? `<div class="col-span-full flex flex-col gap-2">${campoBanco(i, f, p.banco)}${campoPago(i, 'Referencia (autorización o transferencia)', 'referencia', p.referencia, 'autocomplete="off" maxlength="40"')}</div>` : ''}
        ${f?.codFormaPagoMh === '01' ? `<div class="col-span-full grid grid-cols-2 gap-2">${campoPago(i, 'Recibido', 'recibido', p.recibido, NUM)}
          <div><span class="mb-1 block text-sm text-texto-secundario">Cambio</span><div class="flex h-10 items-center rounded-chico bg-estado-exito-fondo px-3 font-semibold text-estado-exito tabular-nums" data-cambio="${i}"></div></div></div>` : ''}
      </li>`;
    }).join('')}</ul>
    <div class="flex items-center gap-3"><button type="button" class="${ENLACE}" data-accion="agregar-pago">+ Agregar forma de pago</button>
      <span id="falta" class="ml-auto text-sm font-semibold tabular-nums" aria-live="polite"></span></div>`;
  } else if (forma(METODOS.find((m) => m[0] === estado.metodo)[2])?.codFormaPagoMh === '01') {
    const rapidos = [...new Set([c.total, Math.ceil(c.total / 10) * 10, Math.ceil(c.total / 20) * 20])].filter((v) => v >= c.total && v > 0);
    cuerpo = `<div class="grid grid-cols-2 gap-3">${campoPago(0, 'Recibido', 'recibido', estado.recibido, NUM, c.total ? c.total.toFixed(2) : '')}
        <div><span class="mb-1 block text-sm text-texto-secundario">Cambio</span><div class="flex h-10 items-center rounded-chico bg-estado-exito-fondo px-3 font-semibold text-estado-exito tabular-nums" id="cambio" aria-live="polite"></div></div></div>
      <div class="flex flex-wrap gap-2">${rapidos.map((v) => `<button type="button" class="h-8 cursor-pointer rounded-full border border-borde-fuerte bg-fondo-superficie px-3 text-sm font-semibold tabular-nums hover:bg-fondo-sutil" data-accion="rapido" data-valor="${v}">${dinero(v)}</button>`).join('')}</div>`;
  } else if (forma(METODOS.find((m) => m[0] === estado.metodo)[2])?.pideReferencia) {
    const f = forma(METODOS.find((m) => m[0] === estado.metodo)[2]);
    cuerpo = `<div class="flex flex-col gap-3">${campoBanco(0, f, estado.banco)}${campoPago(0, 'Referencia (autorización del voucher o transferencia)', 'referencia', estado.referencia, 'autocomplete="off" maxlength="40"')}</div>`;
  }
  $('t-pago').innerHTML = `<div class="grid grid-cols-[1fr_1fr_1fr_1.4fr_1fr] gap-1 rounded-medio bg-neutro-100 p-1" role="group" aria-label="Método de pago">${botones}</div>${cuerpo}`;
}

/** Cambia lo que depende de lo escrito (cambio, falta, botón, errores) sin volver a dibujar los campos. */
function actualizarCobro() {
  const { c, pagos, pg, listo } = estadoCobro();
  const cambio = $('cambio');
  if (cambio) cambio.textContent = dinero(pg.cambio);
  for (const el of document.querySelectorAll('[data-cambio]')) {
    const p = pagos[el.dataset.cambio];
    el.textContent = dinero(p && p.montoRecibido !== '' && Number(p.montoRecibido) >= p.monto ? centavos(Number(p.montoRecibido) - p.monto) : 0);
  }
  const falta = $('falta');
  if (falta) {
    falta.textContent = pg.falta ? `Falta ${dinero(pg.falta)}` : 'Cubre el total';
    falta.className = `ml-auto text-sm font-semibold tabular-nums ${pg.falta ? 'text-estado-aviso' : 'text-estado-exito'}`;
  }
  const boton = $('btn-cobrar');
  boton.disabled = !listo;
  boton.textContent = estado.cobrando ? 'Cobrando…' : (estado.tipoDte === '03' ? `Emitir crédito fiscal ${dinero(c.total)}` : `Cobrar ${dinero(c.total)}`);
  pintarErrores();
}

/** Errores de la venta y de los pagos junto a su campo. El foco se queda donde estaba (mostrarErrores lo mueve). */
function pintarErrores() {
  const form = $('form-venta');
  if (!form) return;
  const { pg, campos } = estadoCobro();
  const errores = { ...campos };
  delete errores.lineas;
  if (estado.pagosVistos) for (const [i, texto] of Object.entries(pg.errores)) errores[`pago-${i}`] = texto;
  const activo = document.activeElement;
  mostrarErrores(form, errores);
  if (document.activeElement !== activo) (activo === document.body ? document.activeElement : activo).focus?.();
}

// --- Clientes --------------------------------------------------------------------

let esperaCliente;
function buscarClientes(texto) {
  clearTimeout(esperaCliente);
  const id = ++estado.peticionClientes;
  const lista = $('resultados-cliente');
  if (texto.trim().length < 2) { lista.innerHTML = ''; return; }
  esperaCliente = setTimeout(async () => {
    try {
      const { contenido } = await listarClientes({ buscar: texto });
      if (id !== estado.peticionClientes || !$('resultados-cliente')) return;
      $('resultados-cliente').innerHTML = contenido.length
        ? contenido.slice(0, 5).map((c) => `<li><button type="button" class="flex w-full cursor-pointer items-baseline justify-between gap-3 rounded-chico px-3 py-2 text-left text-15 hover:bg-fondo-sutil" data-accion="cliente-elegir" data-id="${c.idCliente}"><b class="truncate font-semibold">${escapar(nombreCompleto(c))}</b><span class="text-sm text-texto-secundario">${escapar(c.telefono ?? '')}</span></button></li>`).join('')
        : '<li class="px-3 py-2 text-sm text-texto-secundario">No hay clientes con ese nombre o NIT.</li>';
    } catch {
      if (id === estado.peticionClientes && $('resultados-cliente')) $('resultados-cliente').innerHTML = '<li class="px-3 py-2 text-sm text-estado-error">No se pudo buscar. Inténtelo de nuevo.</li>';
    }
  }, 250);
}

async function elegirCliente(idCliente) {
  try {
    estado.cliente = await obtenerCliente(idCliente); // la ficha trae NIT, NRC y razón social
  } catch (error) {
    $('aviso-api').innerHTML = aviso('aviso-error', 'alerta', error.message);
    return;
  }
  pintarCliente();
  pintarErrores();
  actualizarCobro();
}

// --- Cobrar ----------------------------------------------------------------------

async function cobrar() {
  const { c, pagos, listo } = estadoCobro();
  if (!listo) return;
  const venta = {
    tipoDte: estado.tipoDte, idCliente: estado.cliente?.idCliente ?? null, idCita: estado.cita?.idCita ?? null,
    // Sin Promociones en la API, el descuento va como antes: sumado y con un solo motivo
    ...(!PROMOCIONES_LISTAS && { descuento: c.descuento, motivoDescuento: [...new Set(estado.lineas.map((l) => l.manual?.motivo).filter(Boolean))].join(' · ').slice(0, 100) || null }),
    detalle: estado.lineas.map((l, i) => ({
      [l.tipo === 'servicio' ? 'idServicio' : 'idProducto']: l.id, cantidad: l.cantidad, precioUnitario: l.precio, idEmpleado: l.idEmpleado,
      ...(PROMOCIONES_LISTAS && {
        idPromocion: c.descuentos[i].promo?.idPromocion ?? null,
        descuentoTipo: l.manual?.tipo ?? null, descuentoValor: l.manual?.valor ?? null, motivoDescuento: l.manual?.motivo ?? null,
      }),
    })),
    pagos: pagos.map((p) => ({
      idFormaPago: p.idFormaPago, monto: p.monto, referencia: String(p.referencia ?? '').trim() || null,
      codigoCuentaBanco: formaPorId(p.idFormaPago)?.pideReferencia ? p.codigoCuentaBanco : null,
      // efectivo sin "Recibido" escrito = pagó justo
      montoRecibido: formaPorId(p.idFormaPago)?.codFormaPagoMh !== '01' ? null : (p.montoRecibido === '' ? p.monto : Number(p.montoRecibido)),
    })),
  };
  estado.cobrando = true;
  $('aviso-api').innerHTML = '';
  actualizarCobro();
  try {
    estado.cobrada = await cobrarVenta(venta);
    estado.cobrando = false;
    pintarCobrada();
  } catch (error) {
    estado.cobrando = false;
    await errorDeCobro(error);
  }
}

async function errorDeCobro(error) {
  const codigo = error.detalle?.codigo;
  if (codigo === 'CAJA_CERRADA') {
    estado.caja = null;
    estado.porContar = (await obtenerCajaActual().catch(() => null))?.porContar ?? estado.porContar; // pudo cerrarse sola
    estado.mensaje = { clase: 'aviso-aviso', icono: 'advertencia', texto: 'La caja está cerrada. Ábrala otra vez para cobrar: la venta sigue armada.' };
    pintar();
    return;
  }
  if (codigo === 'PROMOCION_NO_VIGENTE') {
    // Cambió mientras se armaba la venta (o pasó la medianoche): se vuelven a pedir y la recepcionista ve el total nuevo antes de cobrar
    try { estado.promos = await promosDeHoy(); } catch { /* el mensaje de la API basta */ }
    refrescar();
  } else if (codigo === 'STOCK_INSUFICIENTE') {
    try { estado.productos = await listarTodosProductos(); } catch { /* el mensaje de la API basta */ }
    for (const l of estado.lineas) {
      const actual = l.tipo === 'producto' && estado.productos.find((p) => p.idProducto === l.id);
      if (actual && actual.existencia < l.cantidad) {
        l.existencia = actual.existencia;
        l.aviso = actual.existencia ? `Solo quedan ${actual.existencia}. Baja la cantidad.` : 'Se agotó. Quítalo de la venta.';
      }
    }
    refrescar();
  } else {
    actualizarCobro();
  }
  $('aviso-api').innerHTML = aviso('aviso-error', 'alerta', error.message);
}

function pintarCobrada() {
  const r = estado.cobrada;
  const d = r.dte ?? {};
  const imprimible = d.estado === 'PROCESADO' || d.estado === 'CONTINGENCIA'; // lo mismo que Facturación
  const fila =(titulo, texto) => `<li class="px-4 py-3 text-15 leading-snug"><span class="text-sm text-texto-secundario">${titulo}</span><span class="block break-all font-semibold">${texto}</span></li>`;
  $('catalogo').inert = true;
  $('catalogo').classList.add('opacity-55');
  $('form-venta').innerHTML = `
    <div class="flex flex-1 flex-col gap-5 overflow-y-auto p-4 sm:p-6" role="status" data-ayuda="despues-de-cobrar">
      <span class="grid size-14 place-items-center rounded-full bg-estado-exito-fondo text-estado-exito"><svg class="size-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg></span>
      <div><h2 class="text-2xl">Venta cobrada</h2>
        <p class="mt-1 text-texto-secundario">Total <b class="font-semibold text-texto-principal tabular-nums">${dinero(r.total)}</b> · Cambio <b class="font-semibold text-texto-principal tabular-nums">${dinero(r.cambio)}</b></p></div>
      <ul class="divide-y divide-borde-default rounded-medio border border-borde-default">
        ${fila('Documento', escapar(NOMBRE_DTE[r.tipoDte ?? d.tipoDte] ?? ''))}
        ${fila('Número de control', escapar(d.numeroControl ?? '—'))}
        ${fila('Sello de recepción', escapar(d.selloRecibido ?? 'Todavía sin sello'))}
        ${fila('Estado en Hacienda', escapar(ESTADO_DTE[d.estado] ?? d.estado ?? '—'))}
        ${d.fecEmi ? fila('Emitido', escapar(fechaHora(`${d.fecEmi}T${d.horEmi ?? '00:00:00'}`))) : ''}
      </ul>
      ${DATOS_PRUEBA.ventas && !DATOS_PRUEBA.inventario ? aviso('aviso-aviso', 'advertencia', 'Venta de prueba: no se guardó en la base ni descontó inventario. Eso empieza cuando el servidor tenga el cobro (POST /api/ventas).') : ''}
      ${d.estado === 'PENDIENTE' ? '<p class="text-sm text-texto-secundario">Todavía no se transmite a Hacienda: se podrá imprimir cuando tenga sello.</p>' : ''}
      ${d.idDte ? `<div class="mt-auto grid ${imprimible ? 'grid-cols-2' : ''} gap-3">${imprimible ? `<a class="btn btn-secundario" href="dte-imprimir.html?id=${encodeURIComponent(d.idDte)}" target="_blank" rel="opener">Imprimir ${escapar((NOMBRE_DTE[r.tipoDte ?? d.tipoDte] ?? 'documento').toLowerCase())}</a>` : ''}<a class="btn btn-secundario" href="facturacion.html?id=${encodeURIComponent(d.idDte)}">Ver en Facturación</a></div>` : ''}
      <button type="button" class="btn btn-primario btn-grande ${d.idDte ? '' : 'mt-auto '}w-full" data-accion="nueva-venta" id="btn-nueva-venta">Nueva venta</button>
    </div>`;
  $('btn-nueva-venta').focus();
}

function vaciarVenta() {
  if (estado.cita) history.replaceState(null, '', 'pos.html'); // que recargar no vuelva a cargar la cita cobrada
  Object.assign(estado, { tipoDte: '01', cliente: null, cita: null, lineas: [], metodo: 'efectivo', recibido: '', referencia: '', banco: '', pagos: [], pagosVistos: false, cobrada: null, buscar: '' });
}

async function nuevaVenta() {
  vaciarVenta();
  try { [estado.productos, estado.promos] = await Promise.all([listarTodosProductos(), promosDeHoy()]); } catch { /* sigue con lo de antes */ }
  pintarVenta(); // conserva la caja
}

// --- Diálogos --------------------------------------------------------------------

function abrirDialogo({ id, titulo, subtitulo = '', cuerpo, pie }) {
  dialogo.innerHTML = `
    <form id="${id}" ${id === 'form-cierre' ? 'data-ayuda="cerrar-la-caja"' : ''} class="flex max-h-[calc(100dvh-2rem)] flex-col" novalidate>
      <div class="flex items-start gap-3 px-6 pt-6 pb-2">
        <div class="min-w-0"><h2 id="dialogo-titulo" class="text-xl">${titulo}</h2>${subtitulo ? `<p class="text-sm text-texto-secundario">${subtitulo}</p>` : ''}</div>
        <button type="button" data-accion="cerrar-dialogo" class="ml-auto grid size-8 shrink-0 cursor-pointer place-items-center rounded-chico text-texto-secundario hover:bg-fondo-sutil" aria-label="Cerrar">${icono('cerrar')}</button>
      </div>
      <div class="flex flex-col gap-4 overflow-y-auto px-6 py-3"><div id="error-dialogo" class="aviso aviso-error hidden" role="alert"></div>${cuerpo}</div>
      <div class="grid grid-cols-2 gap-3 border-t border-borde-default px-6 pt-4 pb-6"><button type="button" class="btn btn-secundario" data-accion="cerrar-dialogo">Cancelar</button>${pie}</div>
    </form>`;
  if (!dialogo.open) dialogo.showModal();
  return $(id);
}

function cerrarDialogo() {
  dialogo.close();
  dialogo.innerHTML = '';
}

function errorDialogo(texto) {
  const caja = $('error-dialogo');
  caja.innerHTML = `${icono('alerta')}<p>${escapar(texto)}</p>`;
  caja.classList.remove('hidden');
}

/** Cierra la caja abierta o, con el botón de un aviso (data-id), registra el conteo de una que se cerró sola. */
async function dialogoCerrarCaja(boton) {
  const id = Number(boton.dataset.id ?? estado.caja.idCaja);
  // El resumen cambia con cada venta: se pide otra vez al abrir el diálogo (si falla, se usa el que había)
  const actual = await obtenerCajaActual().catch(() => null);
  if (actual) {
    const cambio = estado.caja?.idCaja !== actual.caja?.idCaja; // se cerró sola, o la cerraron o abrieron en otra computadora
    estado.caja = actual.caja;
    estado.porContar = actual.porContar ?? [];
    if (cambio) pintar();
    else pintarAvisosCaja();
  }
  const k = [estado.caja, ...estado.porContar].find((c) => c?.idCaja === id);
  if (!k) {
    estado.mensaje = { clase: 'aviso-aviso', icono: 'info', texto: 'Esa caja ya se cerró y se contó desde otra computadora.' };
    return pintarAvisosCaja();
  }
  const contar = k !== estado.caja;
  const form = abrirDialogo({
    id: 'form-cierre', titulo: contar ? 'Contar efectivo' : 'Cerrar caja',
    subtitulo: `Abierta ${fechaHora(k.abiertaEn)}${contar ? ` · se cerró sola ${fechaHora(k.cerradaEn)}` : ''}`,
    cuerpo: `
      <dl class="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-15 tabular-nums">
        <dt class="text-texto-secundario">Ventas</dt><dd class="text-right">${k.ventas}</dd>
        <dt class="text-texto-secundario">Total vendido</dt><dd class="text-right">${dinero(k.totalVentas)}</dd>
        ${k.porFormaPago.map((f) => `<dt class="pl-4 text-texto-secundario">${escapar(f.nombre)}</dt><dd class="text-right">${dinero(f.monto)}</dd>`).join('')}
        <dt class="text-texto-secundario">Fondo inicial</dt><dd class="text-right">${dinero(k.fondoInicial)}</dd>
        <dt class="font-semibold">Efectivo esperado</dt><dd class="text-right font-semibold">${dinero(k.efectivoEsperado)}</dd>
      </dl>
      ${campo({ nombre: 'efectivoContado', columna: 'efectivo_contado', etiqueta: 'Efectivo contado', obligatorio: true,
        control: `<span class="text-texto-secundario" aria-hidden="true">$</span>${entrada('efectivoContado', '', 'type="number" inputmode="decimal" min="0" step="0.01" placeholder="0.00"')}` })}
      <p id="diferencia" class="text-15 font-semibold" aria-live="polite"></p>`,
    pie: `<button type="submit" class="btn btn-primario">${contar ? 'Guardar conteo' : 'Cerrar caja'}</button>`,
  });
  form.addEventListener('input', () => {
    const n = numero(form.elements.efectivoContado.value);
    const dif = centavos(n - k.efectivoEsperado);
    const texto = !Number.isFinite(n) ? '' : dif > 0 ? `Sobrante de ${dinero(dif)}` : dif < 0 ? `Faltante de ${dinero(-dif)}` : 'Cuadra';
    $('diferencia').textContent = texto;
    $('diferencia').className = `text-15 font-semibold ${dif < 0 ? 'text-estado-error' : dif > 0 ? 'text-estado-aviso' : 'text-estado-exito'}`;
  });
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const n = numero(form.elements.efectivoContado.value);
    if (!montoValido(n)) return mostrarErrores(form, { efectivoContado: 'Escriba el efectivo que contó, con dos decimales como máximo.' });
    mostrarErrores(form, {});
    try {
      const r = await cerrarCaja(k.idCaja, { efectivoContado: n });
      const dif = r.diferencia;
      if (contar) estado.porContar = estado.porContar.filter((c) => c.idCaja !== k.idCaja);
      else estado.caja = null;
      estado.mensaje = { clase: 'aviso-exito', icono: 'info', texto: `${contar ? 'Conteo guardado' : 'Caja cerrada'}. Esperaba ${dinero(r.efectivoEsperado)} y contó ${dinero(r.efectivoContado)}: ${dif > 0 ? `sobrante de ${dinero(dif)}` : dif < 0 ? `faltante de ${dinero(-dif)}` : 'cuadra'}.` };
      cerrarDialogo();
      // Al contar no se repinta la venta: podría estar en pantalla la que se acaba de cobrar
      if (contar) {
        pintarAvisosCaja();
        principal.querySelector('[data-accion="contar-caja"], #f-fondoInicial, #buscar')?.focus();
      } else pintar();
    } catch (error) {
      if (error.detalle?.campos) mostrarErrores(form, error.detalle.campos);
      else errorDialogo(error.message);
    }
  });
  form.elements.efectivoContado.focus();
}

/** Descuento a mano de una línea, en dólares o en porcentaje. Va encima de la promoción, si tiene. */
function dialogoDescuento(boton) {
  const l = lineaDe(boton.dataset.uid);
  const d = calc().descuentos[estado.lineas.indexOf(l)];
  const m = l.manual ?? { tipo: 'MONTO', valor: '', motivo: '' };
  const form = abrirDialogo({
    id: 'form-descuento', titulo: `Descuento en ${escapar(l.nombre)}`,
    subtitulo: `${l.cantidad > 1 ? `${l.cantidad} × ` : ''}${dinero(l.precio)}${d.promo ? ` · ${textoTipo(d.promo)} por promoción: queda en ${dinero(d.neto)}` : ''}`,
    cuerpo: `
      <fieldset><legend class="campo-etiqueta">Tipo</legend><div class="flex gap-2">
        <label class="chip"><input type="radio" name="tipo" value="MONTO" ${m.tipo === 'MONTO' ? 'checked' : ''}>En dólares</label>
        <label class="chip"><input type="radio" name="tipo" value="PORCENTAJE" ${m.tipo === 'PORCENTAJE' ? 'checked' : ''}>En porcentaje</label></div></fieldset>
      ${campo({ nombre: 'valor', columna: 'descuento', etiqueta: 'Descuento', obligatorio: true, ayuda: 'Sobre el precio con IVA, también en crédito fiscal.',
    control: `<span id="signo-dolar" class="text-texto-secundario" aria-hidden="true">$</span>${entrada('valor', m.valor, 'type="number" inputmode="decimal" min="0" step="0.01" class="tabular-nums" aria-describedby="ayuda-valor"')}<span id="signo-pct" class="text-texto-secundario" aria-hidden="true">%</span>` })}
      ${campo({ nombre: 'motivo', columna: 'motivo_descuento', etiqueta: 'Motivo', obligatorio: true, control: entrada('motivo', m.motivo, 'maxlength="100" autocomplete="off" placeholder="Ej.: clienta frecuente"') })}
      ${estado.lineas.length > 1 ? '<label id="caja-todas" class="flex items-start gap-2 text-sm"><input type="checkbox" name="todas" class="mt-0.5 size-4 accent-neutro-900"><span>Aplicar este porcentaje a toda la venta</span></label>' : ''}
      <p class="flex items-baseline justify-between text-15"><span class="text-texto-secundario">La línea queda en</span><b id="queda" class="text-lg font-semibold tabular-nums" aria-live="polite"></b></p>`,
    pie: `<button type="submit" class="btn btn-primario">Aplicar</button>${l.manual ? `<button type="button" class="btn btn-secundario col-span-2" data-accion="quitar-descuento" data-uid="${l.uid}">Quitar descuento</button>` : ''}`,
  });
  const leer = () => ({ tipo: form.elements.tipo.value, valor: numero(form.elements.valor.value), motivo: form.elements.motivo.value.trim() });
  const refrescarDialogo = () => {
    const manual = leer();
    const pct = manual.tipo === 'PORCENTAJE';
    $('signo-dolar').classList.toggle('hidden', pct);
    $('signo-pct').classList.toggle('hidden', !pct);
    $('caja-todas')?.classList.toggle('hidden', !pct);
    $('queda').textContent = dinero(revisarManual(manual, d.neto).valor ? d.neto : d.neto - montoManual(manual, d.neto));
  };
  form.addEventListener('input', () => { mostrarErrores(form, {}); refrescarDialogo(); });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const manual = leer();
    const errores = revisarManual(manual, d.neto);
    mostrarErrores(form, errores);
    if (Object.keys(errores).length) return;
    const todas = manual.tipo === 'PORCENTAJE' && form.elements.todas?.checked;
    for (const x of todas ? estado.lineas : [l]) { x.manual = { ...manual }; x.aviso = ''; }
    cerrarDialogo();
    refrescar();
    enfocar(`[data-accion="descuento"][data-uid="${l.uid}"]`);
  });
  refrescarDialogo();
  form.elements.valor.focus();
}

// --- Datos -----------------------------------------------------------------------

/** Las promociones que rigen hoy. Sin ellas se puede cobrar: si la API no las da (403, 404, 405), se vende a precio normal. */
async function promosDeHoy() {
  if (!PROMOCIONES_LISTAS) return [];
  try {
    return promosDelDia(await listarPromociones(), fechaIso());
  } catch (error) {
    if ([403, 404, 405].includes(error.estado)) return [];
    throw error;
  }
}

async function cargar() {
  const [caja, formas, bancos, catalogo, especialidades, empleados, productos, promos] = await Promise.all([
    obtenerCajaActual(), listarFormasPago(), listarCuentasBanco(), listarServicios(), listarEspecialidades(), listarEmpleados(), listarTodosProductos(), promosDeHoy(),
  ]);
  estado.caja = caja.caja;
  estado.porContar = caja.porContar ?? [];
  estado.formas = formas;
  estado.bancos = bancos;
  estado.ivaPct = catalogo.ivaPct ?? estado.ivaPct;
  estado.servicios = catalogo.servicios.filter((s) => s.activo);
  estado.especialidades = especialidades;
  estado.empleados = empleados.empleados.filter((e) => e.activo && !e.fechaBaja).map((e) => ({ id: e.idEmpleado, nombre: [e.nombreEmpleado, e.apellido].filter(Boolean).join(' ') }));
  estado.productos = productos;
  estado.promos = promos;
  // Domingo = 7 en el horario del salón. Solo avisa: un día cerrado se puede atender (bodas, temporada).
  estado.cerradoHoy = empleados.horarioSalon?.find((h) => h.diaSemana === (new Date().getDay() || 7))?.abierto === false;
}

function nuevoPago(monto = '') {
  return { idFormaPago: (forma('01') ?? estado.formas[0]).idFormaPago, monto, referencia: '', recibido: '', banco: '' };
}

// --- Eventos ---------------------------------------------------------------------

const lineaDe = (uid) => estado.lineas.find((l) => l.uid === Number(uid));
const enfocar = (selector) => principal.querySelector(selector)?.focus();

const ACCIONES = {
  'cerrar-caja': dialogoCerrarCaja,
  'contar-caja': dialogoCerrarCaja,
  cobrar,
  'nueva-venta': nuevaVenta,
  descuento: dialogoDescuento,
  pestana: (b) => { estado.pestana = b.dataset.pestana; pintarPestanas(); pintarGrilla(); },
  agregar: (b) => { agregar(Number(b.dataset.id)); enfocar(`[data-accion="agregar"][data-id="${b.dataset.id}"]`); },
  mas: (b) => { const l = lineaDe(b.dataset.uid); if (l.cantidad < l.existencia) l.cantidad += 1; l.aviso = ''; refrescar(); const m = principal.querySelector(`[data-accion="mas"][data-uid="${l.uid}"]`); (m.disabled ? principal.querySelector(`[data-accion="menos"][data-uid="${l.uid}"]`) : m).focus(); },
  menos: (b) => { const l = lineaDe(b.dataset.uid); if (l.cantidad > 1) l.cantidad -= 1; l.aviso = ''; refrescar(); enfocar(`[data-accion="menos"][data-uid="${l.uid}"]`); },
  /** Agrega lo que falta para el 2x1: más unidades del producto, o el mismo servicio en otra línea (puede hacerlo otra persona). */
  'completar-promo': (b) => {
    const l = lineaDe(b.dataset.uid);
    const falta = faltaParaLlevar(l.articulo, enTicket(l.tipo, l.id), estado.promos)?.faltan ?? 0;
    l.aviso = '';
    if (l.tipo === 'producto') {
      l.cantidad = Math.min(l.existencia, l.cantidad + falta);
      refrescar();
      return enfocar(`[data-accion="menos"][data-uid="${l.uid}"]`);
    }
    const origen = estado.servicios.find((s) => s.idServicio === l.id);
    const nuevas = Array.from({ length: falta }, () => nuevaLinea(origen, true, l.idEmpleado));
    estado.lineas.splice(estado.lineas.indexOf(l) + 1, 0, ...nuevas);
    refrescar();
    return enfocar(`[data-campo-linea="empleado"][data-uid="${nuevas[0]?.uid}"]`);
  },
  quitar: (b) => {
    estado.lineas = estado.lineas.filter((l) => l.uid !== Number(b.dataset.uid));
    refrescar();
  },
  tipo: (b) => {
    if (estado.tipoDte === b.dataset.tipo) return;
    estado.tipoDte = b.dataset.tipo;
    refrescar();
    pintarCliente();
    pintarErrores();
  },
  metodo: (b) => {
    estado.metodo = b.dataset.metodo;
    estado.pagosVistos = false;
    if (estado.metodo === 'mixto' && !estado.pagos.length) estado.pagos = [nuevoPago()];
    $('aviso-api').innerHTML = '';
    pintarPago();
    actualizarCobro();
    enfocar(`[data-accion="metodo"][data-metodo="${estado.metodo}"]`);
  },
  rapido: (b) => { estado.recibido = b.dataset.valor; pintarPago(); estado.pagosVistos = true; actualizarCobro(); },
  'agregar-pago': () => {
    estado.pagos.push(nuevoPago(estadoCobro().pg.falta ? estadoCobro().pg.falta.toFixed(2) : ''));
    pintarPago();
    actualizarCobro();
    enfocar(`[data-k="monto"][data-i="${estado.pagos.length - 1}"]`);
  },
  'quitar-pago': (b) => { estado.pagos.splice(Number(b.dataset.i), 1); pintarPago(); actualizarCobro(); },
  'cliente-elegir': (b) => elegirCliente(Number(b.dataset.id)),
  'cliente-quitar': () => { estado.cliente = null; pintarCliente(); pintarErrores(); actualizarCobro(); $('buscar-cliente').focus(); },
};

principal.addEventListener('click', (e) => {
  const boton = e.target.closest('[data-accion]');
  if (boton && !boton.disabled) ACCIONES[boton.dataset.accion]?.(boton);
});

principal.addEventListener('submit', async (e) => {
  e.preventDefault();
  if (e.target.id !== 'form-caja') return;
  const form = e.target;
  const n = numero(form.elements.fondoInicial.value);
  if (!montoValido(n)) return mostrarErrores(form, { fondoInicial: 'Escriba un monto de cero o más, con dos decimales como máximo.' });
  // ponytail: tope fijo contra ceros de más al teclear; si el salón maneja fondos mayores, subirlo o pasarlo a Configuración
  if (n > FONDO_MAXIMO) return mostrarErrores(form, { fondoInicial: `Revise el monto: el fondo no pasa de ${dinero(FONDO_MAXIMO)}.` });
  mostrarErrores(form, {});
  $('error-caja').classList.add('hidden');
  try {
    estado.caja = await abrirCaja({ fondoInicial: n });
    pintar();
  } catch (error) {
    if (error.detalle?.codigo === 'CAJA_ABIERTA') {
      estado.caja = (await obtenerCajaActual()).caja;
      return pintar();
    }
    if (error.detalle?.campos) return mostrarErrores(form, error.detalle.campos);
    $('error-caja').innerHTML = `${icono('alerta')}<p>${escapar(error.message)}</p>`;
    $('error-caja').classList.remove('hidden');
  }
});

principal.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'buscar') { estado.buscar = t.value; pintarGrilla(); return; }
  if (t.id === 'buscar-cliente') { buscarClientes(t.value); return; }
  if (!t.dataset.k) return;
  estado.pagosVistos = true;
  if (estado.metodo === 'mixto') estado.pagos[Number(t.dataset.i)][t.dataset.k] = t.value;
  else estado[t.dataset.k] = t.value;
  actualizarCobro();
});

principal.addEventListener('change', (e) => {
  const t = e.target;
  if (t.dataset.forma !== undefined) {
    const p = estado.pagos[Number(t.dataset.forma)];
    Object.assign(p, { idFormaPago: Number(t.value), referencia: '', recibido: '', banco: '' });
    estado.pagosVistos = false;
    pintarPago();
    actualizarCobro();
    return;
  }
  const l = t.dataset.uid && lineaDe(t.dataset.uid);
  if (!l) return;
  if (t.dataset.campoLinea === 'empleado') {
    l.idEmpleado = t.value ? Number(t.value) : '';
    actualizarCobro();
  } else if (t.dataset.campoLinea === 'precio') {
    const n = numero(t.value);
    l.precio = Number.isFinite(n) && centavos(n) === n && n >= l.base ? n : l.base; // desde: hacia arriba, nunca menos que el base
    refrescar();
    enfocar(`[data-campo-linea="precio"][data-uid="${l.uid}"]`);
  }
});

dialogo.addEventListener('click', (e) => {
  const boton = e.target.closest('[data-accion]');
  const accion = boton?.dataset.accion;
  if (accion === 'cerrar-dialogo') cerrarDialogo();
  if (accion === 'quitar-descuento') {
    lineaDe(boton.dataset.uid).manual = null;
    cerrarDialogo();
    refrescar();
  }
});
dialogo.addEventListener('close', () => { dialogo.innerHTML = ''; });

document.addEventListener('keydown', (e) => {
  if (e.key === 'F2' && $('buscar')) { e.preventDefault(); $('buscar').focus(); }
});

// --- Arranque --------------------------------------------------------------------

async function iniciar() {
  principal.innerHTML = '<p class="p-8 text-texto-secundario" role="status">Cargando el punto de venta…</p>';
  try {
    await cargar();
    const url = new URLSearchParams(location.search);
    const idCita = Number(url.get('idCita'));
    const idCliente = Number(url.get('idCliente'));
    if (idCita) await cargarCita(idCita);
    else if (idCliente) estado.cliente = await obtenerCliente(idCliente).catch(() => null);
    pintar();
    if (estado.mensajeVenta && $('aviso-api')) $('aviso-api').innerHTML = aviso('aviso-aviso', 'advertencia', estado.mensajeVenta);
  } catch (error) {
    principal.innerHTML = `<div class="p-4 sm:px-8 sm:py-6">${aviso('aviso-error', 'alerta', error.message)}</div>`;
  }
}

if (sesion && !ROLES.includes(sesion.usuario.rol)) {
  principal.innerHTML = `<div class="p-4 sm:px-8 sm:py-6"><div class="aviso aviso-info max-w-xl">${icono('candado')}<p><b class="block font-semibold">El punto de venta es de la administradora y la recepción.</b>Si necesita cobrar algo, pídaselo a la recepcionista.</p></div></div>`;
} else if (sesion) {
  iniciar();
}
