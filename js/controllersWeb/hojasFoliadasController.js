/**
 * hojasFoliadasController.js — Ligia Manzano Salón
 * Hojas foliadas de un libro legal, con el formato del auditor (15 dic): el folio 1 es la portada de autorización y las demás van en blanco,
 * solo con el libro, el contribuyente y el folio. Después se imprime el libro encima y al final se sellan.
 *
 * URL: hojas-foliadas-imprimir.html?libro=contribuyentes|consumidor|compras|diarioMayor|estados
 * Se abre desde la barra de cada libro ("Hojas foliadas").
 */
import { exigirSesion } from '../utils/session.js';
import { icono } from '../utils/icons.js';
import { escapar, fechaIso, nitConGuiones, nrcConGuion, MESES } from '../utils/formato.js';
import { LIBROS_FOLIADOS, htmlHojaFoliada } from '../utils/hojas.js';
import { obtenerLibros } from '../services/librosIvaService.js';
import '../utils/selectores.js'; // calendario (esta página no tiene el menú, que es quien lo carga)

const sesion = exigirSesion();
const $ = (id) => document.getElementById(id);
const ROLES = ['ADMINISTRADOR', 'CONTADOR', 'AUDITOR'];
const MAXIMO = 500; // hojas por tanda

const pedido = new URLSearchParams(location.search).get('libro');
const estado = { emisor: null, libro: LIBROS_FOLIADOS[pedido] ? pedido : 'compras', desde: 1, hasta: 50, resolucion: '', lugar: '', fecha: fechaIso() };

/** Texto del formato de autorización que usa el auditor. Lo que falte sale como línea para llenarlo a mano. */
function portada() {
  const { emisor, hasta, resolucion, lugar, fecha } = estado;
  const linea = (texto, ancho) => (texto ? escapar(texto) : `<span class="inline-block ${ancho} border-b border-texto-principal"></span>`);
  const [anio, mes, dia] = fecha.split('-').map(Number);
  return `<div class="mx-auto my-auto w-full max-w-[175mm] text-center uppercase">
    <p class="mb-4 font-semibold">Resolución N.º: ${linea(resolucion, 'w-24')}</p>
    <div class="flex flex-col gap-2 border border-texto-principal p-6">
      <p>En este lugar y fecha, y por este medio se autoriza:</p>
      <p class="text-sm font-semibold">${escapar(LIBROS_FOLIADOS[estado.libro].nombre)}</p>
      <p>El cual consta de ${hasta} hojas útiles foliadas, de la N.º 1 a la N.º ${hasta}.</p>
      <p>Que servirán para llevar los registros contables de:</p>
      <p class="text-sm font-semibold">${escapar(emisor.nombre)}</p>
      <p>Con NRC: ${escapar(nrcConGuion(emisor.nrc))} y NIT: ${escapar(nitConGuiones(emisor.nit))}.</p>
      <p class="text-justify leading-relaxed">Las hojas han sido selladas como constancia de haberse autorizado de acuerdo con lo establecido en el art. 24 de las Reformas al Código de Comercio
        del D.L. N.º 826, del 26 de enero de 2000, publicado en el D.O. N.º 40, tomo 346 del 25 de febrero de 2000; art. 141 literal d) del Código Tributario del D.L. N.º 230,
        del 14 de diciembre de 2000, publicado en el D.O. N.º 241, tomo 349 del 22 de diciembre de 2000; y art. 17 literal b) de la Ley Reguladora del Ejercicio de la Contaduría
        del D.L. N.º 828, del 26 de enero de 2000, publicado en el D.O. N.º 42, tomo 346 del 29 de febrero de 2000.</p>
      <p class="mt-2">${linea(lugar, 'w-40')}, ${fecha ? `${dia} de ${MESES[mes - 1]} de ${anio}` : linea('', 'w-40')}.</p>
      <p class="mx-auto mt-16 w-72 border-t border-texto-principal"></p>
    </div>
  </div>`;
}

function pintar() {
  const { emisor, desde, hasta } = estado;
  const error = !Number.isInteger(desde) || !Number.isInteger(hasta) || desde < 1 || hasta < desde ? 'El último folio no puede ser menor que el primero.'
    : hasta - desde >= MAXIMO ? `Imprima hasta ${MAXIMO} hojas por tanda.` : '';
  $('imprimir').disabled = Boolean(error) || !emisor;
  $('total').textContent = error || `${hasta - desde + 1} hojas${desde === 1 ? ', con la portada en el folio 1' : ''}`;
  for (const campo of document.querySelectorAll('[data-portada]')) campo.hidden = desde !== 1;
  if (error || !emisor) { if (emisor) $('hojas').innerHTML = ''; return; }
  const { nombre, vertical } = LIBROS_FOLIADOS[estado.libro];
  $('hojas').innerHTML = Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i)
    .map((folio) => htmlHojaFoliada({ emisor, libro: nombre, folio, vertical, cuerpo: folio === 1 ? portada() : '' })).join('');
}

function montar() {
  const caja = (etiqueta, control, ancho, extra = '') => `<label ${extra}><span class="campo-etiqueta">${etiqueta}</span><span class="campo-caja ${ancho}">${control}</span></label>`;
  $('barra').innerHTML = `
    ${caja('Libro', `<select name="libro" class="w-full min-w-0">${Object.entries(LIBROS_FOLIADOS).map(([id, l]) => `<option value="${id}" ${id === estado.libro ? 'selected' : ''}>${l.nombre}</option>`).join('')}</select>`, 'w-80')}
    ${caja('Del folio', `<input name="desde" type="number" min="1" step="1" value="${estado.desde}" class="w-full tabular-nums">`, 'w-24')}
    ${caja('Al folio', `<input name="hasta" type="number" min="1" step="1" value="${estado.hasta}" class="w-full tabular-nums">`, 'w-24')}
    ${caja('N.º de resolución', '<input name="resolucion" type="text" maxlength="30" autocomplete="off" class="w-full">', 'w-40', 'data-portada')}
    ${caja('Lugar', '<input name="lugar" type="text" maxlength="60" autocomplete="off" class="w-full">', 'w-48', 'data-portada')}
    ${caja('Fecha', `<input name="fecha" type="date" value="${estado.fecha}" class="w-full tabular-nums">`, 'w-44', 'data-portada')}
    <button type="button" id="imprimir" class="btn btn-primario" disabled>${icono('imprimir')}Imprimir</button>
    <p id="total" class="py-2.5 text-15 text-texto-secundario tabular-nums" role="status"></p>`;
  $('barra').addEventListener('input', (e) => {
    estado[e.target.name] = ['desde', 'hasta'].includes(e.target.name) ? Number(e.target.value) : e.target.value.trim();
    pintar();
  });
  $('barra').addEventListener('submit', (e) => e.preventDefault());
  $('imprimir').addEventListener('click', () => window.print());
}

const aviso = (icon, clase, html) => { $('hojas').innerHTML = `<div class="aviso ${clase} mx-auto max-w-xl">${icono(icon)}<p>${html}</p></div>`; };

async function iniciar() {
  montar();
  try {
    estado.emisor = (await obtenerLibros(fechaIso().slice(0, 7))).emisor; // solo el nombre, el NIT y el NRC del negocio
    if (!estado.emisor) { aviso('alerta', 'aviso-error', 'Faltan los datos del negocio: complételos en Configuración → Negocio y Hacienda.'); return; }
    pintar();
  } catch (error) {
    aviso('alerta', 'aviso-error', escapar(error.message));
  }
}

if (sesion && !ROLES.includes(sesion.usuario.rol)) {
  $('barra').remove();
  aviso('candado', 'aviso-info', '<b class="block font-semibold">Los libros legales son de la administradora, la contadora y el auditor.</b>Si necesita un dato, pídaselo a la administradora.');
} else if (sesion) {
  iniciar();
}
