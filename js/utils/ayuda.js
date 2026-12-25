/**
 * ayuda.js — Ligia Manzano Salón
 * A qué capítulo del manual (ayuda/*.html, generado por manual/generar-html.js) lleva el botón "?" de la barra.
 * Orden: 1) la acción abierta en pantalla: el último elemento visible con data-ayuda="ancla" (un formulario, un panel);
 *        2) la subvista de la URL (?vista=, ?seccion=); 3) el capítulo de la página.
 */
const PAGINAS = {
  'inicio.html': 'inicio', 'agenda.html': 'agenda', 'pos.html': 'pos', 'clientes.html': 'clientes', 'servicios.html': 'servicios',
  'inventario.html': 'inventario', 'compras.html': 'compras', 'liquidaciones-tarjeta.html': 'liquidaciones', 'empleados.html': 'empleados',
  'comisiones.html': 'comisiones', 'facturacion.html': 'facturacion', 'reportes.html': 'reportes', 'libros-iva.html': 'libros-iva',
  'registro-inventario.html': 'registro-inventario', 'inventario-fisico.html': 'inventario-fisico', 'bitacora.html': 'bitacora',
  'configuracion.html': 'configuracion', 'promociones.html': 'promociones',
  'partidas.html': 'contabilidad#partidas', 'contabilizar.html': 'contabilidad#contabilizar',
  'reportes-contables.html': 'contabilidad#reportes-contables', 'contabilidad-parametros.html': 'contabilidad#parametros',
};

/** Parámetro de la URL → ancla de la sección. */
const SUBVISTAS = {
  'comisiones.html': ['vista', { comisiones: 'comisiones', planilla: 'planilla', QUINCENA_25: 'quincena-25', AGUINALDO: 'aguinaldo' }],
  'configuracion.html': ['seccion', { negocio: 'negocio-y-hacienda', reglas: 'reglas-del-salon', usuarios: 'usuarios-y-roles' }],
  'promociones.html': ['vista', { calendario: 'calendario', plantillas: 'plantillas' }],
  'reportes.html': ['vista', { resumen: 'resumen', contador: 'para-el-contador' }],
};

/** enlaceAyuda('empleados.html', '', 'dar-de-baja') → 'ayuda/empleados.html#dar-de-baja'. Sin capítulo propio, el índice. */
export function enlaceAyuda(archivo, busqueda = '', accion = '') {
  const [capitulo, anclaPagina] = (PAGINAS[archivo] ?? 'index').split('#');
  const [param, anclas] = SUBVISTAS[archivo] ?? [];
  const ancla = accion || (param && anclas[new URLSearchParams(busqueda).get(param)]) || anclaPagina;
  return `ayuda/${capitulo}.html${ancla ? `#${ancla}` : ''}`;
}

/** La acción abierta: el último [data-ayuda] visible de la página. */
export const accionAbierta = () => [...document.querySelectorAll('[data-ayuda]')].filter((e) => e.getClientRects().length).at(-1)?.dataset.ayuda ?? '';
