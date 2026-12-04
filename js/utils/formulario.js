/**
 * formulario.js — Ligia Manzano Salón
 * Piezas de formulario que comparten las pantallas: campo con etiqueta + error, y mostrar errores
 * (los de la validación del frontend y los `campos` que manda el backend en un 400/409).
 */
import { escapar } from './formato.js';
import { icono } from './icons.js';

/**
 * Campo con etiqueta, caja y mensaje de error.
 * @param {{nombre: string, columna: string, etiqueta: string, obligatorio?: boolean, ayuda?: string, control: string}} o
 *        nombre = clave del JSON (camelCase, igual al name del control); columna = columna del SQL (data-campo).
 */
export function campo({ nombre, columna, etiqueta, obligatorio = false, ayuda = '', control }) {
  // min-w-0: dentro de una grilla, un select con opciones largas no debe ensanchar la página
  return `<div data-campo="${columna}" class="min-w-0">
    <label class="campo-etiqueta" for="f-${nombre}">${etiqueta}${obligatorio ? ' <span class="text-estado-error" aria-hidden="true">*</span>' : ' <span class="opcional">opcional</span>'}</label>
    <div class="campo-caja">${control}</div>
    ${ayuda ? `<p class="campo-ayuda" id="ayuda-${nombre}">${ayuda}</p>` : ''}
    <p class="campo-error hidden" id="error-${nombre}"></p>
  </div>`;
}

/** Aviso con icono y texto (`clase`: aviso-error, aviso-exito, aviso-info o aviso-aviso). */
export const aviso = (clase, icon, texto) => `<div class="aviso ${clase}" role="${clase === 'aviso-error' ? 'alert' : 'status'}">${icono(icon)}<p>${escapar(texto)}</p></div>`;

/** <input> con id f-<nombre> y su valor escapado. */
export const entrada = (nombre, valor, extra = '') =>
  `<input id="f-${nombre}" name="${nombre}" value="${escapar(valor ?? '')}" ${extra}>`;

/** Limpia los errores anteriores, marca los nuevos y pone el foco en el primero. */
export function mostrarErrores(form, errores) {
  for (const p of form.querySelectorAll('.campo-error')) {
    p.classList.add('hidden');
    p.textContent = '';
  }
  for (const control of form.querySelectorAll('[aria-invalid]')) control.removeAttribute('aria-invalid');

  for (const [nombre, mensaje] of Object.entries(errores)) {
    const p = form.querySelector(`#error-${nombre}`);
    const control = form.elements[nombre];
    if (!p || !control) continue;
    const controles = control instanceof RadioNodeList ? [...control] : [control];
    p.textContent = mensaje;
    p.classList.remove('hidden');
    for (const c of controles) {
      c.setAttribute('aria-invalid', 'true');
      c.setAttribute('aria-describedby', [`error-${nombre}`, form.querySelector(`#ayuda-${nombre}`) ? `ayuda-${nombre}` : ''].join(' ').trim());
    }
    abrirPlegable(controles[0]);
  }
  const primero = Object.keys(errores).map((n) => form.elements[n]).find(Boolean);
  (primero instanceof RadioNodeList ? primero[0] : primero)?.focus();
}

/** Si el campo con error está dentro de un <details> cerrado, lo abre para que se vea. */
function abrirPlegable(control) {
  const plegable = control?.closest('details');
  if (plegable) plegable.open = true;
}

/**
 * "+ Agregar … que no está" debajo de un select (marca, especialidad, categoría): un enlace que abre una caja con
 * el nombre y "Agregar". `nombre` es el name del input (nombreMarca, nombreEspecialidad…): su error va en #error-<nombre>.
 */
export const htmlAgregarOpcion = (nombre, texto, placeholder, largo = 60) => `
  <button type="button" class="mt-1 cursor-pointer text-sm font-semibold underline underline-offset-2" data-abrir-agregar="${nombre}">+ ${escapar(texto)}</button>
  <div id="caja-${nombre}" class="mt-2 hidden">
    <div class="flex gap-2">
      <div class="campo-caja flex-1"><input id="f-${nombre}" name="${nombre}" maxlength="${largo}" autocomplete="off" aria-label="${escapar(placeholder)}" placeholder="${escapar(placeholder)}"></div>
      <button type="button" class="btn btn-secundario" data-agregar="${nombre}">Agregar</button>
    </div>
    <p class="campo-error hidden" id="error-${nombre}"></p>
  </div>`;

/**
 * Activa la caja de htmlAgregarOpcion dentro de `form`. `crear(texto)` llama a la API y devuelve el registro nuevo;
 * `alAgregar(nuevo)` lo pone en el estado y en el select (y lo deja elegido). Enter en la caja agrega, no envía el formulario.
 */
export function activarAgregarOpcion(form, nombre, { crear, alAgregar }) {
  const input = form.elements[nombre];
  const caja = form.querySelector(`#caja-${nombre}`);
  const error = form.querySelector(`#error-${nombre}`);
  const mostrar = (mensaje) => {
    error.textContent = mensaje;
    error.classList.toggle('hidden', !mensaje);
    input.toggleAttribute('aria-invalid', Boolean(mensaje));
  };
  async function agregar() {
    const texto = input.value.trim().replace(/\s+/g, ' ');
    if (!texto) { mostrar('Escriba el nombre.'); return; }
    try {
      alAgregar(await crear(texto));
      input.value = '';
      mostrar('');
      caja.classList.add('hidden');
    } catch (e) {
      mostrar(e.estado === 404 || e.estado === 405
        ? 'Agregar todavía no está disponible en el servidor. Pídaselo a sistemas.'
        : e.detalle?.campos?.[nombre] ?? e.message);
    }
  }
  form.querySelector(`[data-abrir-agregar="${nombre}"]`).addEventListener('click', () => { caja.classList.remove('hidden'); input.focus(); });
  form.querySelector(`[data-agregar="${nombre}"]`).addEventListener('click', agregar);
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); agregar(); } });
}

/**
 * Lista larga que se busca escribiendo (distritos, actividades económicas): un texto con las sugerencias del navegador
 * (<datalist>, busca en cualquier parte del texto) y un input oculto con el valor elegido. El oculto lleva el `name`,
 * así que el formulario lo lee con form.elements[nombre], igual que un select. opciones = [[valor, texto]].
 * Si lo escrito no es una opción de la lista, el valor queda vacío y la validación del formulario pide elegir.
 */
export function htmlBuscable(nombre, opciones, elegido, placeholder = 'Escriba para buscar') {
  const actual = opciones.find(([v]) => String(v) === String(elegido ?? ''));
  return `<input id="f-${nombre}" list="lista-${nombre}" value="${escapar(actual?.[1] ?? '')}" placeholder="${escapar(placeholder)}" autocomplete="off" data-buscable="${nombre}" class="w-full">
    <input type="hidden" name="${nombre}" value="${escapar(actual?.[0] ?? '')}">
    <datalist id="lista-${nombre}">${opciones.map(([v, t]) => `<option value="${escapar(t)}" data-valor="${escapar(v)}"></option>`).join('')}</datalist>`;
}

// Un solo oyente para todos los buscables de la página: pasa el valor de la opción escrita o elegida al input oculto
if (typeof document !== 'undefined') {
  document.addEventListener('input', (e) => {
    const texto = e.target.closest?.('[data-buscable]');
    if (!texto) return;
    const opcion = [...(texto.list?.options ?? [])].find((o) => o.value === texto.value.trim());
    texto.form.elements[texto.dataset.buscable].value = opcion?.dataset.valor ?? '';
  }, true); // en captura: el oculto ya tiene su valor cuando el formulario recibe el input (cambios sin guardar, cálculos)
}
