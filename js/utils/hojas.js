/**
 * hojas.js — Ligia Manzano Salón
 * Hojas carta foliadas para imprimir (libros de IVA y registro de control de inventarios):
 * reparto de filas por hoja, HTML de cada folio (clases .hoja* de css/input.css) y la barra de impresión.
 * Prueba del reparto: npm test
 */
import './estilos.js'; // aplica la grilla de cada hoja (la CSP bloquea style="…")
import { icono } from './icons.js';
import { escapar, nitConGuiones, nrcConGuion } from './formato.js';
import { centavos } from './calculos.js';

/** Filas de 2 líneas de 10 mm en una hoja carta horizontal con 10 mm de margen: caben 16 con el encabezado. */
export const FILAS_POR_HOJA = 16;
/** En carta vertical caben 22. */
export const FILAS_VERTICAL = 22;

/** Lo que sale en el encabezado de la hoja cuando faltan el nombre, el NIT y el NRC del negocio. */
export const AVISO_SIN_EMISOR = 'Faltan los datos del negocio';

/** Nombre del contador que se recuerda entre libros. */
export const CLAVE_CONTADOR = 'lms.libro-contador';
export const CLAVE_AUDITOR = 'lms.libro-auditor';

export const leerLocal = (clave) => { try { return localStorage.getItem(clave); } catch { return null; } };
export const guardarLocal = (clave, valor) => { try { localStorage.setItem(clave, valor); } catch { /* sin almacenamiento: se pierde el recordatorio */ } };

/**
 * Los libros legales y cómo se folian (auditor, 15 dic): primero se imprimen las hojas con su folio, después el libro encima y al final se sellan.
 * El folio 1 es la portada, así que las filas empiezan en el 2. El Diario y el Mayor son un solo libro.
 */
export const LIBROS_FOLIADOS = {
  contribuyentes: { nombre: 'Libro de ventas a contribuyentes' },
  consumidor: { nombre: 'Libro de ventas a consumidores finales' },
  compras: { nombre: 'Libro de compras' },
  diarioMayor: { nombre: 'Libro Diario Mayor', vertical: true },
  estados: { nombre: 'Libro de Estados Financieros', vertical: true },
};
export const claveFolio = (libro) => `lms.libro-folio.${libro}`;
const CLAVE_SOBRE = 'lms.libro-sobre-foliadas';
/** ¿El libro se imprime sobre hojas que ya tienen folio? Sí, mientras no se diga lo contrario en la barra. */
export const sobreFoliadas = () => leerLocal(CLAVE_SOBRE) !== 'no';
export const textoFolio = (n) => `Folio N.º: ${String(n).padStart(7, '0')}`;
/** Qué hojas hay que poner en la impresora (o cuál sigue, si el folio sale con el libro). */
export const textoSiguiente = ({ sobre, folio }, hojas) => (sobre
  ? `Ponga en la impresora ${hojas === 1 ? `la hoja con folio ${folio}` : `las hojas con folio ${folio} a ${folio + hojas - 1}`}.`
  : `Siguiente folio: ${folio + hojas}`);

/** Primer folio recordado de un libro (entero >= 1; `inicial` si no hay). */
export function folioGuardado(clave, inicial = 1) {
  const folio = Number(leerLocal(clave));
  return Number.isInteger(folio) && folio >= 1 ? folio : inicial;
}

export const fechaDMY = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
export const montoHoja = (n) => (centavos(n) + 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); // +0: evita "-0.00"

/**
 * Reparte las filas en hojas. Si en la última no caben los totales y la firma (`reserva` filas), van en una hoja extra.
 * Un encabezado (`tipo: 'enc'`) no se queda solo al pie de una hoja: pasa a la siguiente con sus filas.
 */
export function repartir(filas, reserva, porHoja = FILAS_POR_HOJA) {
  const hojas = [];
  for (let i = 0; i < filas.length;) {
    let fin = Math.min(i + porHoja, filas.length);
    let corte = fin;
    while (fin < filas.length && corte > i + 1 && filas[corte - 1]?.tipo === 'enc') corte--;
    if (filas[corte - 1]?.tipo !== 'enc') fin = corte; // una hoja hecha solo de encabezados se deja como está
    hojas.push(filas.slice(i, fin));
    i = fin;
  }
  if (!hojas.length || hojas.at(-1).length > porHoja - reserva) hojas.push([]);
  return hojas;
}

/** Las celdas de una fila; `valores` ya es HTML. Las columnas con `num` van a la derecha. */
export const celdas = (columnas, valores, clases = '') => valores.map((v, i) => `<span class="${columnas[i].num ? 'text-right' : ''} ${clases}">${v}</span>`).join('');

/**
 * Un folio. columnas: [{ h, num?, c: (fila) => html }]. `subtitulo`, `totales` (un html por columna) y `pie` son HTML ya escapado;
 * `totales` y `pie` se pasan solo en la última hoja. `folio` es opcional (una partida suelta no se folia). `derecha` es texto (ej. "Mes: noviembre de 2026").
 * `sobre`: la hoja ya trae arriba el libro, el contribuyente y el folio; se deja libre ese espacio (una fila menos) y el folio no se imprime.
 */
export function htmlHoja({ emisor, titulo, derecha, folio, subtitulo = '', grilla, columnas, filas, totales = null, pie = '', vertical = false, sobre = false }) {
  const primeraNum = columnas.findIndex((c) => c.num);
  // Sin emisor (la API lo manda null mientras no se carguen los datos del negocio) la hoja no se cae: lo avisa en su lugar
  const datosNegocio = emisor
    ? `<b class="block font-semibold">${escapar(emisor.nombre)}</b>NIT ${escapar(nitConGuiones(emisor.nit))} · NRC ${escapar(nrcConGuion(emisor.nrc))}`
    : `<b class="block font-semibold text-estado-error">${AVISO_SIN_EMISOR}</b>Configuración → Negocio y Hacienda`;
  return `<section class="hoja ${vertical ? 'hoja-vertical' : ''}" data-estilo="--grilla: ${grilla}">
    ${sobre ? `<p class="hoja-franja text-texto-secundario print:invisible"><span>Espacio del encabezado que ya trae la hoja</span><span>${textoFolio(folio)}</span></p>` : ''}
    <header class="hoja-encabezado">
      <p>${datosNegocio}</p>
      <h1 class="text-center text-base">${escapar(titulo)}</h1>
      <p class="text-right">${escapar(derecha)}${folio && !sobre ? `<b class="block font-semibold">Folio ${folio}</b>` : ''}</p>
    </header>
    ${subtitulo ? `<p class="mb-1 truncate text-sm">${subtitulo}</p>` : ''}
    <div class="hoja-fila hoja-cabecera">${celdas(columnas, columnas.map((c) => escapar(c.h)))}</div>
    ${filas.map((r) => `<div class="hoja-fila">${celdas(columnas, columnas.map((c) => c.c(r)))}</div>`).join('')}
    ${totales ? `<div class="hoja-fila hoja-total">${columnas.map((c, i) => `<span class="${c.num || i === primeraNum - 1 ? 'text-right' : ''}">${totales[i]}</span>`).join('')}</div>` : ''}
    ${pie}
  </section>`;
}

/** Una hoja foliada en blanco: arriba el libro, el contribuyente y el folio; `cuerpo` (HTML ya escapado) solo en la portada. */
export const htmlHojaFoliada = ({ emisor, libro, folio, vertical = false, cuerpo = '' }) => `<section class="hoja ${vertical ? 'hoja-vertical' : ''}">
    <header class="hoja-franja"><p class="uppercase"><b class="block font-semibold">${escapar(libro)}</b>${escapar(emisor?.nombre ?? AVISO_SIN_EMISOR)}</p><p>${textoFolio(folio)}</p></header>
    ${cuerpo}
  </section>`;

/**
 * La barra de arriba (no sale al imprimir): volver, primer folio, nombre del contador (y del auditor, si `estado` trae `auditor`) e imprimir.
 * `estado` es { folio, contador, auditor?, sobre? }; los cambios lo actualizan y llaman a `alCambiar`. `sobre` (los libros de LIBROS_FOLIADOS) agrega
 * la casilla «Sobre hojas ya foliadas» y, con `libro`, el enlace para imprimir esas hojas. `alImprimir` guarda los recordatorios.
 * Deja un <p id="siguiente"> para que la pantalla escriba el siguiente folio.
 */
export function montarBarra(barra, { volverHref, volverTexto, estado, alCambiar, alImprimir, libro }) {
  barra.innerHTML = `
    <a href="${volverHref}" class="btn btn-secundario">${icono('izquierda')}${escapar(volverTexto)}</a>
    <label><span class="campo-etiqueta">Primer folio</span><span class="campo-caja w-32"><input id="folio" type="number" min="1" step="1" value="${estado.folio}" class="w-full tabular-nums"></span></label>
    <label><span class="campo-etiqueta">Nombre del contador</span><span class="campo-caja w-72"><input id="contador" type="text" value="${escapar(estado.contador)}" autocomplete="off" class="w-full"></span></label>
    ${estado.auditor === undefined ? '' : `<label><span class="campo-etiqueta">Nombre del auditor</span><span class="campo-caja w-72"><input id="auditor" type="text" value="${escapar(estado.auditor)}" autocomplete="off" class="w-full"></span></label>`}
    ${estado.sobre === undefined ? '' : `<label class="flex min-h-11 items-center gap-2 text-15"><input id="sobre" type="checkbox" ${estado.sobre ? 'checked' : ''} class="size-4">Sobre hojas ya foliadas</label>`}
    <button type="button" id="imprimir" class="btn btn-primario">${icono('imprimir')}Imprimir</button>
    ${libro ? `<a href="hojas-foliadas-imprimir.html?libro=${libro}" target="_blank" rel="opener" class="btn btn-secundario">Hojas foliadas</a>` : ''}
    <p id="siguiente" class="py-2.5 text-15 text-texto-secundario tabular-nums"></p>`;

  document.getElementById('folio').addEventListener('input', (e) => {
    const n = Number(e.target.value);
    estado.folio = Number.isInteger(n) && n >= 1 ? n : 1;
    alCambiar();
  });
  document.getElementById('contador').addEventListener('input', (e) => { estado.contador = e.target.value.trim(); alCambiar(); });
  document.getElementById('auditor')?.addEventListener('input', (e) => { estado.auditor = e.target.value.trim(); alCambiar(); });
  document.getElementById('sobre')?.addEventListener('change', (e) => { estado.sobre = e.target.checked; guardarLocal(CLAVE_SOBRE, estado.sobre ? 'si' : 'no'); alCambiar(); });
  document.getElementById('imprimir').addEventListener('click', () => { alImprimir(); window.print(); });
}

/** "Nombre y firma del contador" para el pie de la última hoja. */
export const pieFirma = (contador) => `<p class="mt-auto flex items-end gap-2 text-sm">Nombre y firma del contador: <span class="inline-block w-64 border-b border-texto-principal"></span> Nombre: <b class="font-semibold">${escapar(contador)}</b></p>`;

/** Varias firmas en el pie de la última hoja (p. ej. el acta de inventario físico). firmas: [{ rotulo, nombre? }]; `nombre` es texto; `ancho`: clase de ancho de cada firma (w-64 para tres). */
export const pieFirmas = (firmas, ancho = 'w-96') => `<div class="mt-auto flex items-end justify-around gap-8 text-sm">${firmas.map((f) => `<p class="${ancho} text-center"><span class="block border-b border-texto-principal pt-8"></span>${escapar(f.rotulo)}${f.nombre ? `<b class="block font-semibold">${escapar(f.nombre)}</b>` : ''}</p>`).join('')}</div>`;
