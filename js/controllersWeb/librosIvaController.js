/**
 * librosIvaController.js — Ligia Manzano Salón
 * Pantalla Libros de IVA (solo lectura): los 5 anexos del F-07 de un mes (ventas a contribuyentes,
 * consumidor final, compras, anulados y anticipo del 2 %), el débito y crédito fiscal del mes, y las descargas:
 * el CSV que se sube a Hacienda y el libro en Excel para la contadora.
 *
 * URL: libros-iva.html?periodo=2026-11&libro=compras
 */
import { montarLayout } from '../utils/layout.js';
import { icono } from '../utils/icons.js';
import { escapar, dinero, numero, fechaCorta, fechaIso, mesAnio, lineasNegocio } from '../utils/formato.js';
import { centavos } from '../utils/calculos.js';
import { aWindows1252, crearXlsx, descargar } from '../utils/xlsx.js';
import { obtenerLibros, resumenF07 } from '../services/librosIvaService.js';
import { generarImpuestosMes } from '../services/contabilidadService.js';

const sesion = montarLayout();
const $ = (id) => document.getElementById(id);

/** Quién entra (la API también responde 403). Recepción no ve los libros. */
const ROLES = ['ADMINISTRADOR', 'CONTADOR', 'AUDITOR'];
const MES_ACTUAL = fechaIso().slice(0, 7);

const estado = { periodo: MES_ACTUAL, libro: 'contribuyentes', datos: null, peticion: 0 };

const TIPO = { '01': 'Factura', '03': 'CCF', '05': 'NC', '06': 'ND', '09': 'DTE 09' };
const TIPO_LARGO = { '01': 'Factura', '03': 'Crédito fiscal', '05': 'Nota de crédito', '06': 'Nota de débito', '09': 'Liquidación de tarjeta' };
const corto = (texto, n = 4) => `…${String(texto ?? '').slice(-n)}`;
const conSigno = (r, monto) => dineroFirmado((r.signo ?? 1) * monto);
const dineroFirmado = (monto) => (monto < 0 ? `−${dinero(Math.abs(monto))}` : dinero(monto)); // anulaciones del art. 87
const suma = (filas, campo, conSignoDe = true) => centavos(filas.reduce((s, r) => s + (conSignoDe ? (r.signo ?? 1) : 1) * (r[campo] ?? 0), 0));

/**
 * Cada libro: de dónde salen sus filas, cómo se ven en la lista y cómo van en el Excel.
 * archivo: nombre corto (el manual pide hasta 25 caracteres).
 */
const LIBROS = {
  contribuyentes: {
    pestana: 'Contribuyentes', titulo: 'Ventas a contribuyentes', clave: 'ventasContribuyentes', archivo: 'ventas-ccf',
    cabecera: ['Fecha', 'Documento', 'Gravado', 'IVA', 'Total'],
    fila: (r) => [fechaCorta(r.fecha),
      `<b class="block truncate font-semibold">${escapar(r.nombre)}</b><small class="text-13 text-texto-secundario">${TIPO[r.tipoDocumento]} · ${corto(r.numeroResolucion)}${r.ivaRetenido ? ` · retenido ${dinero(r.ivaRetenido)}` : ''}</small>`,
      conSigno(r, r.ventasGravadas), conSigno(r, r.debitoFiscal), conSigno(r, r.totalVentas)],
    totales: (f) => [suma(f, 'ventasGravadas'), suma(f, 'debitoFiscal'), suma(f, 'totalVentas')],
    excel: {
      columnas: ['N.º', 'Fecha', 'Tipo', 'N.º de control', 'Código de generación', 'Sello de recepción', 'NIT o NRC', 'NRC', 'DUI', 'Cliente',
        'Exentas', 'No sujetas', 'Gravadas', 'Débito fiscal', 'IVA retenido', 'IVA percibido', 'Total'],
      anchos: [6, 12, 16, 34, 34, 46, 16, 10, 11, 34, 11, 11, 12, 12, 12, 12, 12],
      fila: (r) => [r.correlativo, r.fecha, TIPO_LARGO[r.tipoDocumento], r.numeroResolucion, r.numeroDocumento, r.serie, r.nitNrc, r.nrc, r.dui, r.nombre,
        r.signo * r.ventasExentas, r.signo * r.ventasNoSujetas, r.signo * r.ventasGravadas, r.signo * r.debitoFiscal, r.signo * r.ivaRetenido, r.signo * r.ivaPercibido, r.signo * r.totalVentas],
      sumar: [10, 11, 12, 13, 14, 15, 16],
    },
  },
  consumidor: {
    pestana: 'Consumidor final', titulo: 'Ventas a consumidor final', clave: 'consumidorFinal', archivo: 'ventas-cf',
    cabecera: ['Día', 'Facturas', 'Gravado con IVA', 'IVA incluido', 'Total'],
    fila: (r) => [fechaCorta(r.fecha),
      r.esAnulacion
        ? `<b class="block font-semibold">Anulación de factura ${escapar(corto(r.numeroControlDel))}</b><small class="block truncate text-13 text-texto-secundario">emitida el ${fechaCorta(r.fechaDocumento)}</small>`
        : `<b class="block font-semibold">${numero(r.documentos)} ${r.documentos === 1 ? 'factura' : 'facturas'}</b><small class="block truncate font-mono text-xs text-texto-secundario">${escapar(r.establecimiento)} · ${escapar(corto(r.numeroControlDel, 6))} a ${escapar(corto(r.numeroControlAl, 6))}</small>`,
      dineroFirmado(r.ventasGravadas), dineroFirmado(r.ivaIncluido), dineroFirmado(r.totalVentas)],
    totales: (f) => [suma(f, 'ventasGravadas'), suma(f, 'ivaIncluido'), suma(f, 'totalVentas')],
    excel: {
      columnas: ['N.º', 'Fecha', 'Establecimiento', 'N.º de control del', 'N.º de control al', 'Facturas', 'Del (código de generación)', 'Al (código de generación)',
        'Exentas', 'No sujetas', 'Gravadas (con IVA)', 'IVA incluido', 'Total', 'Anulación'],
      anchos: [6, 12, 16, 34, 34, 10, 34, 34, 11, 11, 16, 12, 12, 11],
      fila: (r) => [r.correlativo, r.fecha, r.establecimiento, r.numeroControlDel, r.numeroControlAl, r.esAnulacion ? -r.documentos : r.documentos,
        r.delDocumento, r.alDocumento, r.ventasExentas, r.ventasNoSujetas, r.ventasGravadas, r.ivaIncluido, r.totalVentas, r.esAnulacion ? 'Sí' : ''],
      sumar: [5, 8, 9, 10, 11, 12],
    },
  },
  compras: {
    pestana: 'Compras', titulo: 'Compras', clave: 'compras', archivo: 'compras',
    cabecera: ['Fecha', 'Proveedor', 'Gravado', 'Crédito fiscal', 'Total'],
    fila: (r) => [fechaCorta(r.fecha),
      `<b class="block truncate font-semibold">${escapar(r.nombre)}</b><small class="text-13 text-texto-secundario">${TIPO[r.tipoDocumento]} · ${corto(r.numeroDocumento, 6)}${r.anticipoIva ? ` · anticipo ${dinero(r.anticipoIva)}` : ''}</small>`,
      conSigno(r, r.comprasGravadas), conSigno(r, r.creditoFiscal), conSigno(r, r.totalDocumento)],
    totales: (f) => [suma(f, 'comprasGravadas'), suma(f, 'creditoFiscal'), suma(f, 'totalDocumento')],
    excel: {
      // Importaciones, IVA retenido y sujetos excluidos van en 0: el salón no los tiene, pero el libro del contador trae esas columnas
      columnas: ['N.º', 'Fecha', 'Tipo', 'Documento', 'NIT o NRC', 'NRC', 'DUI', 'Proveedor', 'Exentas', 'Exentas import.', 'Gravadas', 'Gravadas import.',
        'Crédito fiscal', 'Anticipo a cuenta', 'IVA retenido', 'IVA percibido', 'Total', 'Sujetos excluidos'],
      anchos: [6, 12, 20, 34, 16, 10, 11, 34, 11, 14, 12, 15, 13, 16, 12, 13, 12, 16],
      fila: (r) => [r.correlativo, r.fecha, TIPO_LARGO[r.tipoDocumento], r.numeroDocumento, r.nitNrc, r.nrc, r.dui, r.nombre,
        r.signo * r.comprasExentas, 0, r.signo * r.comprasGravadas, 0, r.signo * r.creditoFiscal, r.anticipoIva ?? 0, 0, r.signo * r.ivaPercibido, r.signo * r.totalDocumento, 0],
      sumar: [8, 9, 10, 11, 12, 13, 14, 15, 16, 17],
    },
  },
  anulados: {
    pestana: 'Anulados', titulo: 'Documentos anulados', clave: 'anulados', archivo: 'anulados',
    cabecera: ['Fecha', 'Documento', '', '', 'Estado'],
    fila: (r) => [fechaCorta(r.fecha),
      `<b class="block font-semibold">${TIPO_LARGO[r.tipoDocumento]} ${corto(r.numeroResolucion)}</b><small class="text-13 text-texto-secundario">emitida el ${fechaCorta(r.fechaDocumento)}</small>`,
      '', '', '<span class="insignia insignia-apagada">Invalidado</span>'],
    totales: null,
    excel: {
      columnas: ['N.º', 'Fecha de invalidación', 'Fecha del documento', 'Tipo', 'N.º de control', 'Código de generación', 'Sello de recepción'],
      anchos: [6, 20, 19, 16, 34, 38, 46],
      fila: (r) => [r.correlativo, r.fecha, r.fechaDocumento, TIPO_LARGO[r.tipoDocumento], r.numeroResolucion, r.codigoGeneracion, r.serie],
      sumar: [],
    },
  },
  anticipo: {
    pestana: 'Anticipo 2 %', titulo: 'Anticipo a cuenta del 2 %', clave: 'anticipos', archivo: 'anticipo-iva',
    cabecera: ['Fecha', 'Banco', '', 'Monto sujeto', 'Anticipo'],
    fila: (r) => [fechaCorta(r.fecha),
      `<b class="block truncate font-semibold">${escapar(r.nombre)}</b><small class="block truncate text-13 ${r.serie ? 'text-texto-secundario' : 'text-estado-error'}">${escapar(r.numeroLiquidacion)}${r.serie ? '' : ' · falta el sello de recepción'}</small>`,
      '', dinero(r.montoSujeto), dinero(r.anticipoIva)],
    totales: (f) => ['', suma(f, 'montoSujeto'), suma(f, 'anticipoIva')],
    excel: {
      columnas: ['N.º', 'Fecha', 'Documento', 'Código de generación', 'Sello de recepción', 'NIT', 'DUI', 'NRC', 'Banco', 'Monto sujeto', 'Anticipo 2 %'],
      anchos: [6, 12, 34, 34, 46, 16, 11, 10, 34, 14, 13],
      fila: (r) => [r.correlativo, r.fecha, r.numeroLiquidacion, r.numeroDocumento, r.serie, r.nit, r.dui, r.nrc, r.nombre, r.montoSujeto, r.anticipoIva],
      sumar: [9, 10],
    },
  },
};
/** Los que no son un libro legal: se descargan, pero no se imprimen foliados. */
const NO_SE_IMPRIMEN = ['anulados', 'anticipo'];

const tituloMes = (periodo) => mesAnio(`${periodo}-01`);
const sumarMeses = (periodo, n) => fechaIso(new Date(Number(periodo.slice(0, 4)), Number(periodo.slice(5, 7)) - 1 + n, 1)).slice(0, 7);

// --- Resumen del mes ---------------------------------------------------------

/** Débito y crédito fiscal del mes. Las notas de crédito restan. Remanente y anticipos los pone la contadora en el F-07. */
function pintarResumen(d) {
  const debito = centavos(suma(d.ventasContribuyentes, 'debitoFiscal') + suma(d.consumidorFinal, 'ivaIncluido', false));
  const credito = suma(d.compras, 'creditoFiscal');
  const percibido = suma(d.compras, 'ivaPercibido');
  const diferencia = centavos(debito - credito);
  const tarjeta = (titulo, monto, detalle) => `<div class="tarjeta rounded-grande px-4 py-3">
      <p class="text-13 text-texto-secundario">${titulo}</p>
      <p class="text-xl font-semibold tabular-nums">${dinero(monto)}</p>
      <p class="text-13 text-texto-secundario">${detalle}</p>
    </div>`;
  $('resumen').innerHTML = [
    tarjeta('Débito fiscal', debito, 'IVA de las ventas'),
    tarjeta('Crédito fiscal', credito, percibido ? `IVA de las compras · más ${dinero(percibido)} de percepción` : 'IVA de las compras'),
    tarjeta(diferencia >= 0 ? 'Diferencia a pagar' : 'Diferencia a favor', Math.abs(diferencia), 'Antes de remanente y anticipos'),
  ].join('');

  const aviso = $('aviso');
  aviso.classList.toggle('hidden', !d.pendientes.sinSello);
  aviso.classList.toggle('flex', Boolean(d.pendientes.sinSello));
  aviso.innerHTML = `${icono('advertencia')}<p>${d.pendientes.sinSello === 1
    ? '1 documento del mes está en contingencia: ya sale en el libro, pero hay que transmitirlo'
    : `${numero(d.pendientes.sinSello)} documentos del mes están en contingencia: ya salen en el libro, pero hay que transmitirlos`} a Hacienda antes de declarar.</p>`;
}

// --- Casillas del F-07 y partida de impuestos del mes --------------------------

/** Lo que la contadora copia al F-07 (fn_resumen_iva) y el botón que arma la partida de IVA y pago a cuenta del mes. */
async function pintarF07(id, mensaje = '') {
  const caja = $('f07');
  let r;
  try {
    r = await resumenF07(estado.periodo);
  } catch {
    caja.classList.add('hidden'); // el resto de la pantalla sirve igual
    return;
  }
  if (id !== estado.peticion) return;
  const aPagar = centavos(r.debitoCcf + r.debitoCf - r.creditoFiscal - r.ivaPercibido - r.ivaRetenido - r.anticipoIva - r.remanenteAnterior);
  const fila = (casilla, texto, monto) => `<li class="flex justify-between gap-3 border-b border-neutro-100 py-1.5 tabular-nums">
      <span>${casilla ? `<b class="mr-2 font-mono text-13 text-texto-secundario">${casilla}</b>` : ''}${texto}</span><span>${dinero(monto)}</span></li>`;
  const puede = ['ADMINISTRADOR', 'CONTADOR', 'AUDITOR'].includes(sesion.usuario.rol);
  caja.innerHTML = `
    <div class="flex flex-wrap items-baseline justify-between gap-2">
      <h3 class="font-semibold">Para el F-07 de ${tituloMes(estado.periodo)}</h3>
      ${puede ? '<button type="button" id="generar-impuestos" class="btn btn-secundario h-9 px-3 text-sm">Generar partida de impuestos</button>' : ''}
    </div>
    <ul class="mt-2 text-15">
      ${fila('161', 'Anticipo a cuenta del 2 % (tarjetas)', r.anticipoIva)}
      ${fila('162', 'Retención del 1 % que hicieron los clientes', r.ivaRetenido)}
      ${fila('163', 'Percepción del 1 % que cobraron los proveedores', r.ivaPercibido)}
      ${fila('164', 'Remanente del mes anterior', r.remanenteAnterior)}
      ${fila('', aPagar >= 0 ? 'IVA a pagar' : 'Remanente para el mes siguiente', Math.abs(aPagar))}
      ${fila('', `Pago a cuenta (1.75 % de ${dinero(r.ingresosBrutos)} de ingresos)`, r.pagoACuenta)}
    </ul>
    <p id="f07-mensaje" class="mt-2 text-13 text-texto-secundario">${mensaje || 'La partida de impuestos queda en borrador en Contabilidad para que la revise y la aplique.'}</p>`;
  caja.classList.remove('hidden');
  $('generar-impuestos')?.addEventListener('click', generarImpuestos);
}

async function generarImpuestos(e) {
  const boton = e.currentTarget;
  const [anio, mes] = estado.periodo.split('-').map(Number);
  boton.disabled = true;
  try {
    await generarImpuestosMes(anio, mes);
    const enlace = `partidas.html?${new URLSearchParams({ anio, mes, estado: 'BORRADOR' })}`;
    $('f07-mensaje').innerHTML = `Partida de impuestos creada en borrador. <a class="font-semibold text-texto-principal underline" href="${enlace}">Verla en Contabilidad</a>`;
  } catch (error) {
    $('f07-mensaje').innerHTML = `<span class="text-estado-error">${escapar(error.message)}</span>`;
    boton.disabled = false;
  }
}

// --- Lista del libro elegido -------------------------------------------------

const celdas = (valores) => valores.map((v, i) => {
  const clase = ['', 'min-w-0', 'text-right @max-lg:hidden', 'text-right @max-lg:hidden', 'text-right'][i];
  return `<span class="${clase}">${v}</span>`;
}).join('');

function pintarLibro() {
  const libro = LIBROS[estado.libro];
  const filas = estado.datos?.[libro.clave] ?? [];
  for (const b of $('libros').querySelectorAll('[data-libro]')) b.setAttribute('aria-pressed', String(b.dataset.libro === estado.libro));
  $('cabecera').innerHTML = celdas(libro.cabecera);
  $('lista').innerHTML = filas.map((r) => `<div class="fila-iva min-h-14 border-b border-neutro-100 py-2 text-15 tabular-nums">${celdas(libro.fila(r))}</div>`).join('');
  const vacia = filas.length === 0;
  $('lista-estado').classList.toggle('hidden', !vacia);
  $('lista-estado').textContent = `No hay documentos en ${libro.titulo.toLowerCase()} de ${tituloMes(estado.periodo)}.`;
  const totales = $('totales');
  totales.classList.toggle('hidden', vacia || !libro.totales);
  if (!vacia && libro.totales) {
    const [a, b, c] = libro.totales(filas).map((t) => (t === '' ? '' : dinero(t)));
    totales.innerHTML = celdas(['Total', `${numero(filas.length)} ${filas.length === 1 ? 'fila' : 'filas'}`, a, b, c]);
  }
  $('descargar-csv').disabled = !filas.some((r) => r.lineaCsv !== null); // puede haber solo filas del libro (anulados, liquidaciones)
  $('descargar-excel').disabled = vacia;
  $('imprimir').disabled = vacia || NO_SE_IMPRIMEN.includes(estado.libro);
  history.replaceState(null, '', `${location.pathname}?periodo=${estado.periodo}&libro=${estado.libro}`);
}

function pintarPestanas() {
  // El anticipo llega con la migración 1.14: si la API todavía no lo manda, no se muestra su pestaña
  $('libros').innerHTML = Object.entries(LIBROS).filter(([clave]) => clave !== 'anticipo' || estado.datos?.anticipos).map(([clave, l]) => {
    const n = estado.datos?.[l.clave]?.length;
    return `<button type="button" data-libro="${clave}" aria-pressed="${clave === estado.libro}" class="whitespace-nowrap">${l.pestana}${n === undefined ? '' : ` <span class="font-normal tabular-nums">${numero(n)}</span>`}</button>`;
  }).join('');
}

async function cargar() {
  const id = ++estado.peticion;
  $('titulo-mes').textContent = tituloMes(estado.periodo);
  $('mes').value = estado.periodo;
  $('mes-siguiente').disabled = estado.periodo >= MES_ACTUAL;
  $('lista').setAttribute('aria-busy', 'true');
  try {
    const datos = await obtenerLibros(estado.periodo);
    if (id !== estado.peticion) return;
    estado.datos = datos;
    pintarResumen(datos);
    pintarPestanas();
    pintarLibro();
    pintarF07(id);
  } catch (error) {
    if (id !== estado.peticion) return;
    estado.datos = null;
    $('resumen').innerHTML = '';
    $('f07').classList.add('hidden');
    $('lista').innerHTML = '';
    $('totales').classList.add('hidden');
    $('lista-estado').classList.remove('hidden');
    $('lista-estado').innerHTML = `<div class="aviso aviso-error mx-auto max-w-md text-left">${icono('alerta')}<p>${escapar(error.message)}</p></div>`;
  } finally {
    $('lista').removeAttribute('aria-busy');
  }
}

// --- Descargas ---------------------------------------------------------------

/** El archivo para "Subir detalle" del F-07: las líneas que arma la base, sin encabezados, separadas por punto y coma. */
function descargarCsv() {
  const libro = LIBROS[estado.libro];
  const lineas = estado.datos[libro.clave].filter((r) => r.lineaCsv !== null).map((r) => r.lineaCsv); // sin las filas que solo van en el libro
  descargar(`${libro.archivo}-${estado.periodo}.csv`, aWindows1252(`${lineas.join('\r\n')}\r\n`), 'text/csv;charset=windows-1252');
}

/** El libro para la contadora: todas las columnas, montos como número (las notas de crédito en negativo) y totales. */
function descargarExcel() {
  const libro = LIBROS[estado.libro];
  const { columnas, anchos, fila, sumar } = libro.excel;
  const filas = estado.datos[libro.clave].map(fila);
  const totales = columnas.map((_, i) => (i === 0 ? 'Totales' : sumar.includes(i) ? centavos(filas.reduce((s, f) => s + f[i], 0)) : ''));
  const archivo = crearXlsx([columnas, ...filas, ...(sumar.length ? [totales] : [])], {
    hoja: `${libro.pestana.replace(' %', '%')} ${estado.periodo}`, anchos, totales: sumar.length > 0,
    titulo: libro.titulo, subtitulo: [...lineasNegocio(estado.datos.emisor), `Mes: ${tituloMes(estado.periodo)} · montos en dólares (US$)`], enteros: ['N.º', 'Facturas'],
  });
  descargar(`libro-${libro.archivo}-${estado.periodo}.xlsx`, archivo);
}

// --- Eventos -----------------------------------------------------------------

if (sesion && !ROLES.includes(sesion.usuario.rol)) {
  $('principal').innerHTML = `<div class="p-4 sm:px-8 sm:py-6"><div class="aviso aviso-info max-w-xl">${icono('candado')}<p><b class="block font-semibold">Los libros de IVA son de la administradora, la contadora y el auditor.</b>Si necesita un dato, pídaselo a la administradora.</p></div></div>`;
} else if (sesion) {
  const params = new URLSearchParams(location.search);
  if (/^\d{4}-\d{2}$/.test(params.get('periodo') ?? '') && params.get('periodo') <= MES_ACTUAL) estado.periodo = params.get('periodo');
  if (LIBROS[params.get('libro')]) estado.libro = params.get('libro');

  $('mes-anterior').innerHTML = icono('izquierda');
  $('mes-siguiente').innerHTML = icono('derecha');
  $('mes').max = MES_ACTUAL;
  $('descargar-csv').innerHTML = `${icono('descargar')}Archivo para Hacienda`;
  $('descargar-excel').innerHTML = `${icono('descargar')}Libro en Excel`;
  $('imprimir').innerHTML = `${icono('imprimir')}Imprimir libro`;
  $('nota').textContent = 'Hecho según el manual de anexos del F-07 de Hacienda. Las notas de crédito restan. Antes de subir un archivo, revíselo con la contadora.';

  $('mes-anterior').addEventListener('click', () => { estado.periodo = sumarMeses(estado.periodo, -1); cargar(); });
  $('mes-siguiente').addEventListener('click', () => { estado.periodo = sumarMeses(estado.periodo, 1); cargar(); });
  $('mes').addEventListener('change', (e) => {
    if (!e.target.value || e.target.value > MES_ACTUAL) return;
    estado.periodo = e.target.value;
    cargar();
  });
  $('libros').addEventListener('click', (e) => {
    const boton = e.target.closest('[data-libro]');
    if (!boton) return;
    estado.libro = boton.dataset.libro;
    pintarLibro();
  });
  $('descargar-csv').addEventListener('click', descargarCsv);
  $('descargar-excel').addEventListener('click', descargarExcel);
  $('imprimir').addEventListener('click', () => window.open(`libro-iva-imprimir.html?periodo=${estado.periodo}&libro=${estado.libro}`, '_blank'));

  pintarPestanas();
  cargar();
}
