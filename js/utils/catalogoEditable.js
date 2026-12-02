/**
 * catalogoEditable.js — Ligia Manzano Salón
 * Lista corta de nombres que se agregan, renombran y borran en el panel (marcas, categorías, especialidades).
 * htmlCatalogo arma la sección (un <form> con id cat-<id>); activarCatalogo le da vida. Tras cada cambio llama a
 * alCambiar(), que debe refrescar el estado y volver a pintar la sección con los datos nuevos.
 */
import { escapar } from './formato.js';
import { htmlAgregarOpcion, activarAgregarOpcion } from './formulario.js';

const ENLACE = 'cursor-pointer text-sm font-semibold underline underline-offset-2';

function htmlFila({ id, nombre }, puedeEditar) {
  return `<li class="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-neutro-100 py-2 last:border-0" data-fila="${id}" data-nombre="${escapar(nombre)}">${htmlNormal(nombre, puedeEditar)}</li>`;
}

const htmlNormal = (nombre, puedeEditar) => `<span class="min-w-0 flex-1 break-words">${escapar(nombre)}</span>${puedeEditar
  ? `<button type="button" class="${ENLACE}" data-cat="renombrar" aria-label="Renombrar ${escapar(nombre)}">Renombrar</button>
     <button type="button" class="${ENLACE} text-estado-error decoration-rojo-200" data-cat="borrar" aria-label="Borrar ${escapar(nombre)}">Borrar</button>` : ''}`;

const htmlEditar = (nombre, largo) => `<div class="campo-caja min-w-0 flex-1"><input name="renombre" value="${escapar(nombre)}" maxlength="${largo}" autocomplete="off" aria-label="Nuevo nombre"></div>
  <button type="button" class="btn btn-primario" data-cat="guardar">Guardar</button>
  <button type="button" class="btn btn-secundario" data-cat="cancelar">Cancelar</button>`;

const htmlConfirmar = (nombre) => `<span class="min-w-0 flex-1">¿Borrar «${escapar(nombre)}»? Solo se puede si nada la usa.</span>
  <button type="button" class="btn btn-peligro" data-cat="confirmar">Sí, borrar</button>
  <button type="button" class="btn btn-secundario" data-cat="cancelar">No</button>`;

/**
 * @param {{id: string, titulo: string, items: {id: number, nombre: string}[], vacio: string, puedeEditar?: boolean,
 *          agregar: {texto: string, placeholder: string, largo?: number}}} o
 *        id = name del input de agregar (nombreMarca…); sin puedeEditar solo se ve la lista.
 */
export function htmlCatalogo({ id, titulo, items, vacio, puedeEditar = true, agregar }) {
  return `<form id="cat-${id}" class="px-6 py-2" novalidate>
    <h3 class="panel-titulo">${escapar(titulo)}</h3>
    ${puedeEditar ? htmlAgregarOpcion(id, agregar.texto, agregar.placeholder, agregar.largo) : ''}
    ${items.length ? `<ul class="mt-2 text-sm">${items.map((i) => htmlFila(i, puedeEditar)).join('')}</ul>` : `<p class="mt-2 text-sm text-texto-secundario">${escapar(vacio)}</p>`}
  </form>`;
}

/**
 * @param {HTMLFormElement} contenedor  el #cat-<id> que devolvió htmlCatalogo
 * @param {{id: string, largo?: number, crear: (nombre: string) => Promise<any>, renombrar: (id: number, nombre: string) => Promise<any>,
 *          borrar: (id: number) => Promise<any>, alCambiar: () => any}} o
 */
export function activarCatalogo(contenedor, { id, largo = 60, crear, renombrar, borrar, alCambiar }) {
  contenedor.addEventListener('submit', (e) => e.preventDefault());
  if (contenedor.querySelector(`[data-abrir-agregar="${id}"]`)) activarAgregarOpcion(contenedor, id, { crear, alAgregar: () => alCambiar() });

  function pintar(fila, html, error = '') {
    fila.innerHTML = `${html}<p class="campo-error ${error ? '' : 'hidden'} basis-full" role="alert">${escapar(error)}</p>`;
    fila.querySelector('input')?.focus();
  }
  const normal = (fila) => pintar(fila, htmlNormal(fila.dataset.nombre, true));
  async function intentar(fila, boton, accion, volver) {
    boton.disabled = true;
    try {
      await accion();
      await alCambiar();
    } catch (e) {
      // 404/405: el endpoint todavía no está en el servidor (mismo aviso que Agregar)
      pintar(fila, volver(), [404, 405].includes(e.estado) ? 'Todavía no está disponible en el servidor. Pídeselo a sistemas.' : e.message);
    }
  }

  contenedor.addEventListener('click', (e) => {
    const boton = e.target.closest('[data-cat]');
    const fila = boton?.closest('[data-fila]');
    if (!fila) return;
    const idFila = Number(fila.dataset.fila);
    const nombre = fila.dataset.nombre;
    switch (boton.dataset.cat) {
      case 'renombrar': pintar(fila, htmlEditar(nombre, largo)); break;
      case 'borrar': pintar(fila, htmlConfirmar(nombre)); break;
      case 'cancelar': normal(fila); break;
      case 'guardar': {
        const nuevo = fila.querySelector('input').value.trim().replace(/\s+/g, ' ');
        if (!nuevo) { pintar(fila, htmlEditar(nombre, largo), 'Escriba el nombre.'); break; }
        if (nuevo === nombre) { normal(fila); break; }
        intentar(fila, boton, () => renombrar(idFila, nuevo), () => htmlEditar(nuevo, largo));
        break;
      }
      case 'confirmar': intentar(fila, boton, () => borrar(idFila), () => htmlNormal(nombre, true)); break;
      default:
    }
  });

  contenedor.addEventListener('keydown', (e) => {
    const fila = e.target.closest('[data-fila]');
    if (!fila || e.target.name !== 'renombre') return;
    if (e.key === 'Enter') { e.preventDefault(); fila.querySelector('[data-cat="guardar"]').click(); }
    if (e.key === 'Escape') { e.stopPropagation(); normal(fila); }
  });
}
