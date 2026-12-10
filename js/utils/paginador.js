/**
 * paginador.js — Ligia Manzano Salón
 * «Anterior · 51–100 de 132 · Siguiente» bajo las listas paginadas de la API
 * (50 por página; la bitácora, 100). Si todo cabe en una página, no se muestra.
 */
import { numero } from './formato.js';

/** Qué se muestra en la página; null si todo cabe en una sola. */
export function rangoPagina({ pagina, tamano, total }) {
  const paginas = Math.ceil(total / tamano);
  if (paginas <= 1) return null;
  return { desde: pagina * tamano + 1, hasta: Math.min(total, (pagina + 1) * tamano), anterior: pagina > 0, siguiente: pagina < paginas - 1 };
}

/** Pinta el paginador en `el` (o lo oculta). */
export function pintarPaginador(el, { pagina, tamano, total }) {
  const r = rangoPagina({ pagina, tamano, total });
  el.classList.toggle('hidden', !r);
  if (!r) { el.innerHTML = ''; return; }
  const boton = (texto, destino, activo) =>
    `<button type="button" class="btn btn-secundario h-9 px-3 text-sm" data-pagina="${destino}" ${activo ? '' : 'disabled'}>${texto}</button>`;
  el.innerHTML = `<nav class="flex items-center justify-between gap-3" aria-label="Páginas">
      ${boton('Anterior', pagina - 1, r.anterior)}
      <span class="text-sm text-texto-secundario" aria-live="polite">${numero(r.desde)}–${numero(r.hasta)} de ${numero(total)}</span>
      ${boton('Siguiente', pagina + 1, r.siguiente)}
    </nav>`;
}

/** Llama a `ir(pagina)` cuando se pulsa Anterior o Siguiente. */
export function alPaginar(el, ir) {
  el.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pagina]');
    if (b && !b.disabled) ir(Number(b.dataset.pagina));
  });
}
