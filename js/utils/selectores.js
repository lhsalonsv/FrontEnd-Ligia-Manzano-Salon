/**
 * selectores.js — Ligia Manzano Salón
 * Calendario y selector de hora propios, para todas las pantallas (los carga layout.js). Solo cambian cómo se elige:
 * el valor que leen los formularios y la API es el mismo de siempre ('AAAA-MM-DD', 'AAAA-MM' y 'HH:MM' en 24 h).
 *
 * - Fecha y mes: siguen siendo <input type="date|month">, así que también se pueden escribir. Aquí solo se cambia la
 *   ventana del navegador por la nuestra. En celular y tablet queda la del teléfono, que ya es cómoda para el dedo.
 * - Hora: campoHora() dibuja un <button value="14:30"> que muestra «2:30 p. m.». Un botón con `name` está en
 *   form.elements y tiene .value, .disabled y .focus(), igual que un input.
 * Al elegir se avisa con los eventos input y change, como hace el navegador. Prueba de las funciones puras: npm test
 */
import { escapar, fechaIso, MESES } from './formato.js';
import { aHora, minutos } from './agenda.js';
import { hora12 } from './horario.js';
import { icono } from './icons.js';

// --- Funciones puras ---------------------------------------------------------

/** 'AAAA-MM' → los días que se dibujan, de domingo a sábado, con los que completan la primera y la última semana. */
export function diasDelMes(mes) {
  const primero = new Date(`${mes}-01T00:00:00`);
  const inicio = fechaIso(primero, -primero.getDay());
  const dias = [];
  for (let d = inicio; dias.length % 7 || d.slice(0, 7) <= mes; d = fechaIso(d, 1)) dias.push(d);
  return dias;
}

/** ('2026-12', 1) → '2027-01' */
export function moverMes(mes, n) {
  const [a, m] = mes.split('-').map(Number);
  const total = a * 12 + m - 1 + n;
  return `${String(Math.floor(total / 12)).padStart(4, '0')}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/** Horas cada 15 minutos entre `min` y `max`, las dos incluidas. */
export function horasEntre(min, max) {
  const horas = [];
  for (let m = Math.ceil(minutos(min) / 15) * 15; m <= minutos(max); m += 15) horas.push(aHora(m));
  return horas;
}

/**
 * Lo que se escribe a mano → 'HH:MM', o '' si no es una hora: '10:20', '1020', '2:20 pm', '220p', '14:20', '8'.
 * Sin a. m. ni p. m., si de madrugada queda fuera de `min`–`max` y de tarde cabe, es de tarde ('2:20' → '14:20').
 */
export function leerHora(texto, min, max) {
  const partes = String(texto).toLowerCase().replace(/[\s.]/g, '').match(/^(\d{1,2})(?::?(\d{2}))?(am?|pm?|m)?$/);
  if (!partes) return '';
  let h = Number(partes[1]);
  const m = Number(partes[2] ?? 0);
  const sufijo = partes[3]?.[0];
  if (h > 23 || m > 59 || (sufijo && (h < 1 || h > 12))) return '';
  if (sufijo) h = (h % 12) + (sufijo === 'a' ? 0 : 12);
  const hora = aHora(h * 60 + m);
  const tarde = aHora((h + 12) * 60 + m);
  const cabe = (x) => x >= min && x <= max;
  return !sufijo && h < 12 && !cabe(hora) && cabe(tarde) ? tarde : hora;
}

// --- Campo de hora -----------------------------------------------------------

const textoHora = (valor) => (valor ? hora12(valor) : 'Elegir');

/**
 * Campo de hora. `min` y `max` son las horas que se ofrecen (no impiden escribir otra: eso lo revisa cada formulario).
 * `extra` = más atributos (data-*, disabled, aria-label).
 */
export const campoHora = ({ nombre, valor = '', min, max, extra = '', conIcono = true }) =>
  `<button type="button" role="combobox" aria-haspopup="dialog" aria-expanded="false" id="f-${nombre}" name="${nombre}" value="${escapar(valor)}" class="campo-hora" data-hora data-min="${min || '05:00'}" data-max="${max || '23:00'}" ${extra}><span>${textoHora(valor)}</span>${conIcono ? icono('reloj') : ''}</button>`;

// --- Ventana -----------------------------------------------------------------

const DIAS_CORTOS = ['do', 'lu', 'ma', 'mi', 'ju', 'vi', 'sá'];
const CAMPOS = 'input[type="date"], input[type="month"], [data-hora]';
const FORMATO = { date: /^[12]\d{3}-\d{2}-\d{2}$/, month: /^[12]\d{3}-\d{2}$/ }; // a medio escribir, el año llega como 0002;

/** La ventana abierta: { campo, tipo, caja, vista: 'dias' | 'meses' | 'horas', mes }. Solo hay una a la vez. */
let abierta = null;

const tipoDe = (campo) => ('hora' in campo.dataset ? 'hora' : campo.getAttribute('type'));
const valorDe = ({ campo, tipo }) => (tipo === 'hora' || FORMATO[tipo].test(campo.value) ? campo.value : '');

/** Un botón de la cuadrícula. `marca` = hoy. */
const celda = (valor, texto, { elegido, marca, apagado, tenue, etiqueta, clase = '' }) =>
  `<button type="button" tabindex="-1" class="selector-celda ${clase} ${marca ? 'es-hoy' : ''} ${tenue ? 'es-de-otro-mes' : ''}" data-valor="${valor}" aria-pressed="${Boolean(elegido)}" ${marca ? 'aria-current="date"' : ''} ${etiqueta ? `aria-label="${etiqueta}"` : ''} ${apagado ? 'disabled' : ''}>${texto}</button>`;

const cabecera = (titulo, { antes, despues, que }) => `<div class="flex items-center gap-1 pb-2">
  <button type="button" class="selector-flecha" data-mover="-1" aria-label="${que} anterior" ${antes ? '' : 'disabled'}>${icono('izquierda')}</button>
  ${titulo}
  <button type="button" class="selector-flecha" data-mover="1" aria-label="${que} siguiente" ${despues ? '' : 'disabled'}>${icono('derecha')}</button></div>`;

function htmlDias(v, min, max) {
  const [anio, m] = v.mes.split('-').map(Number);
  const hoy = fechaIso();
  const dias = diasDelMes(v.mes).map((d) => celda(d, Number(d.slice(8)), {
    elegido: d === valorDe(v), marca: d === hoy, tenue: d.slice(0, 7) !== v.mes, apagado: d < min || d > max,
    etiqueta: `${Number(d.slice(8))} de ${MESES[Number(d.slice(5, 7)) - 1]} de ${d.slice(0, 4)}`,
  })).join('');
  const titulo = `<button type="button" class="selector-titulo" data-ver-meses aria-label="${MESES[m - 1]} de ${anio}: elegir otro mes">${MESES[m - 1]} ${anio}</button>`;
  return `${cabecera(titulo, { antes: `${v.mes}-01` > min, despues: `${moverMes(v.mes, 1)}-01` <= max, que: 'Mes' })}
    <div class="grid grid-cols-7 text-center text-xs text-texto-secundario" aria-hidden="true">${DIAS_CORTOS.map((d) => `<span class="py-1">${d}</span>`).join('')}</div>
    <div class="grid grid-cols-7 justify-items-center gap-y-0.5">${dias}</div>`;
}

function htmlMeses(v, min, max) {
  const anio = v.mes.slice(0, 4);
  const elegido = valorDe(v).slice(0, 7);
  const meses = MESES.map((nombre, i) => {
    const mes = `${anio}-${String(i + 1).padStart(2, '0')}`;
    return celda(mes, nombre.slice(0, 3), {
      elegido: mes === elegido, marca: mes === fechaIso().slice(0, 7), apagado: mes < min.slice(0, 7) || mes > max.slice(0, 7), etiqueta: `${nombre} de ${anio}`, clase: 'es-mes',
    });
  }).join('');
  return `${cabecera(`<span class="selector-titulo">${anio}</span>`, { antes: anio > min.slice(0, 4), despues: anio < max.slice(0, 4), que: 'Año' })}
    <div class="grid grid-cols-3 gap-1">${meses}</div>`;
}

function htmlHoras({ campo }) {
  const horas = horasEntre(campo.dataset.min, campo.dataset.max);
  const bloque = (titulo, lista) => {
    if (!lista.length) return '';
    const huecos = '<span></span>'.repeat((minutos(lista[0]) % 60) / 15); // cada fila es una hora: :00 :15 :30 :45
    return `<h3 class="pt-1 pb-1 text-13 text-texto-secundario">${titulo}</h3><div class="grid grid-cols-4 gap-1">${huecos}${lista.map((h) =>
      celda(h, hora12(h).split(' ')[0], { elegido: h === campo.value, etiqueta: hora12(h), clase: 'es-hora' })).join('')}</div>`;
  };
  return `<form class="campo-caja mb-2 min-h-10" data-escribir novalidate><input type="text" autocomplete="off" aria-label="Escribir otra hora" placeholder="Escribir: 10:20 o 2:20 pm"></form>
    <div class="selector-horas">${bloque('Mañana', horas.filter((h) => h < '12:00'))}${bloque('Tarde', horas.filter((h) => h >= '12:00'))}</div>`;
}

function pie(v, min, max) {
  if (v.tipo === 'hora') return '';
  const hoy = fechaIso().slice(0, v.tipo === 'month' ? 7 : 10);
  const borrable = valorDe(v) && v.campo.closest('[data-campo]')?.querySelector('.opcional'); // solo lo opcional se puede dejar vacío
  return `<div class="mt-2 flex justify-between border-t border-borde-default pt-2">
    <button type="button" class="selector-enlace" data-valor="${hoy}" ${hoy < min || hoy > max ? 'disabled' : ''}>${v.tipo === 'month' ? 'Este mes' : 'Hoy'}</button>
    ${borrable ? '<button type="button" class="selector-enlace" data-valor="">Borrar</button>' : ''}</div>`;
}

/** Dibuja la ventana. `enfocar` = data-valor de la celda que recibe el foco, o el selector de un botón. */
function pintar(enfocar) {
  const v = abierta;
  const [min, max] = v.tipo === 'hora' ? [] : [v.campo.min || '0000-00-00', v.campo.max || '9999-99-99'];
  const cuerpo = { dias: htmlDias, meses: htmlMeses, horas: htmlHoras }[v.vista](v, min, max);
  v.caja.innerHTML = cuerpo + pie(v, min, max);
  if (!enfocar) return;
  const destino = v.caja.querySelector(/^\d/.test(enfocar) ? `.selector-celda[data-valor="${enfocar}"]` : enfocar);
  (destino && !destino.disabled ? destino : v.caja.querySelector('.selector-celda:not(:disabled)'))?.focus();
}

/** Debajo del campo; arriba si abajo no cabe. Nunca fuera de la pantalla. */
function colocar() {
  const { campo, caja } = abierta;
  const c = (campo.closest('.campo-caja') ?? campo).getBoundingClientRect();
  const { offsetWidth: ancho, offsetHeight: alto } = caja;
  const abajo = c.bottom + 6 + alto <= innerHeight - 8 || c.top < alto + 14;
  caja.style.left = `${Math.max(8, Math.min(c.left, innerWidth - ancho - 8))}px`;
  caja.style.top = `${Math.max(8, abajo ? Math.min(c.bottom + 6, innerHeight - alto - 8) : c.top - alto - 6)}px`;
}

/** Por dónde empieza el foco: lo elegido; si no hay nada, hoy o las 9 de la mañana. */
const celdaInicial = (v) => valorDe(v) || (v.tipo === 'hora' ? '09:00' : fechaIso().slice(0, v.tipo === 'month' ? 7 : 10));

function abrir(campo, { foco }) {
  cerrar();
  const tipo = tipoDe(campo);
  const caja = document.createElement('div');
  caja.className = 'selector';
  caja.popover = 'manual';
  caja.setAttribute('role', 'dialog');
  caja.setAttribute('aria-label', { date: 'Elegir fecha', month: 'Elegir mes', hora: 'Elegir hora' }[tipo]);
  abierta = { campo, tipo, caja, vista: { date: 'dias', month: 'meses', hora: 'horas' }[tipo] };
  abierta.mes = celdaInicial(abierta).slice(0, 7);
  if (campo.max && tipo !== 'hora' && abierta.mes > campo.max.slice(0, 7)) abierta.mes = campo.max.slice(0, 7);
  // Dentro de un <dialog> abierto todo lo de afuera está bloqueado: la ventana tiene que ir adentro
  (campo.closest('dialog') ?? document.body).append(caja);
  for (const evento of ['click', 'input', 'change', 'submit']) caja.addEventListener(evento, (e) => e.stopPropagation()); // no son de la pantalla
  caja.addEventListener('click', alClic);
  caja.addEventListener('input', (e) => e.target.removeAttribute('aria-invalid'));
  caja.addEventListener('keydown', alTeclear);
  caja.addEventListener('submit', alEscribirHora);
  caja.showPopover();
  campo.setAttribute('aria-expanded', 'true');
  pintar(foco ? celdaInicial(abierta) : '');
  // Las horas usan el espacio que haya arriba o abajo del campo: si cabe todo el día, no hay que desplazarse
  const horas = caja.querySelector('.selector-horas');
  const lugar = (campo.closest('.campo-caja') ?? campo).getBoundingClientRect();
  if (horas) horas.style.maxHeight = `${Math.max(180, Math.max(lugar.top, innerHeight - lugar.bottom) - 14 - (caja.offsetHeight - horas.offsetHeight))}px`;
  colocar();
  // La hora elegida (o las 9) a la vista, sin mover la página
  const vista = horas?.querySelector(`[data-valor="${campo.value || '09:00'}"]`);
  if (vista) horas.scrollTop = vista.offsetTop - horas.clientHeight / 2;
}

function cerrar({ devolverFoco = false } = {}) {
  if (!abierta) return;
  const { campo, caja } = abierta;
  abierta = null; // antes de quitarla: al quitarla se mueve el foco
  if (tipoDe(campo) === 'hora') campo.setAttribute('aria-expanded', 'false'); else campo.removeAttribute('aria-expanded');
  if (devolverFoco) campo.focus({ preventScroll: true });
  caja.remove();
}

function elegir(valor) {
  const { campo } = abierta;
  const cambio = campo.value !== valor;
  campo.value = valor;
  cerrar({ devolverFoco: true });
  if (!cambio) return;
  campo.dispatchEvent(new Event('input', { bubbles: true }));
  campo.dispatchEvent(new Event('change', { bubbles: true }));
}

function mover(sentido) {
  abierta.mes = moverMes(abierta.mes, abierta.vista === 'meses' ? sentido * 12 : sentido);
}

function alClic(e) {
  const boton = e.target.closest('button');
  if (!boton) return;
  if (boton.dataset.mover) { mover(Number(boton.dataset.mover)); pintar(`[data-mover="${boton.dataset.mover}"]`); colocar(); return; }
  if ('verMeses' in boton.dataset) { abierta.vista = 'meses'; pintar(abierta.mes); return; }
  const { valor } = boton.dataset;
  if (abierta.tipo === 'date' && abierta.vista === 'meses' && boton.matches('.selector-celda')) {
    Object.assign(abierta, { vista: 'dias', mes: valor });
    pintar('[data-ver-meses]');
    colocar();
    return;
  }
  elegir(valor);
}

function alEscribirHora(e) {
  e.preventDefault();
  const { campo, caja } = abierta;
  const hora = leerHora(caja.querySelector('input').value, campo.dataset.min, campo.dataset.max);
  if (hora) elegir(hora);
  else caja.querySelector('input').setAttribute('aria-invalid', 'true');
}

/** Flechas por la cuadrícula; RePág y AvPág cambian de mes (o de año, si se ven los meses). */
function alTeclear(e) {
  const actual = document.activeElement.closest('.selector-celda')?.dataset.valor;
  if (!actual) return;
  const { vista } = abierta;
  const [fila, pagina] = { dias: [7, 0], meses: [3, 12], horas: [4, 4] }[vista];
  const pasos = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -fila, ArrowDown: fila, PageUp: -pagina, PageDown: pagina };
  if (!(e.key in pasos)) return;
  e.preventDefault();
  const n = pasos[e.key];
  let nuevo;
  if (vista === 'horas') nuevo = aHora(Math.min(24 * 60 - 15, Math.max(0, minutos(actual) + n * 15)));
  else if (vista === 'meses') nuevo = moverMes(actual, n);
  else if (e.key.startsWith('Page')) {
    const mes = moverMes(actual.slice(0, 7), e.key === 'PageUp' ? -1 : 1);
    nuevo = fechaIso(new Date(Number(mes.slice(0, 4)), Number(mes.slice(5)), 0)); // el último día, por si el mes es más corto
    if (nuevo.slice(8) > actual.slice(8)) nuevo = `${mes}${actual.slice(7)}`;
  } else nuevo = fechaIso(actual, n);
  const { campo } = abierta;
  if (vista !== 'horas') {
    const fuera = (campo.min && nuevo < campo.min.slice(0, nuevo.length)) || (campo.max && nuevo > campo.max.slice(0, nuevo.length));
    if (fuera) return;
    const cambia = vista === 'dias' ? nuevo.slice(0, 7) !== abierta.mes : nuevo.slice(0, 4) !== abierta.mes.slice(0, 4);
    if (cambia) { abierta.mes = nuevo.slice(0, 7); pintar(nuevo); colocar(); return; }
  }
  abierta.caja.querySelector(`.selector-celda[data-valor="${nuevo}"]`)?.focus();
}

// --- Oyentes de la página (en captura, para ir antes que el navegador y las pantallas) ------------------------------

if (typeof document !== 'undefined') {
  const campoDe = (e) => e.target.closest?.(CAMPOS);
  /** En celular y tablet, el calendario del teléfono; la hora siempre es la nuestra. */
  const delTelefono = (campo) => tipoDe(campo) !== 'hora' && matchMedia('(pointer: coarse)').matches;

  document.addEventListener('click', (e) => {
    const campo = campoDe(e);
    if (!campo || campo.matches(':disabled, [readonly]') || delTelefono(campo)) return;
    e.preventDefault(); // no abre la ventana del navegador
    const esHora = tipoDe(campo) === 'hora';
    if (abierta?.campo === campo) { if (esHora) cerrar({ devolverFoco: true }); return; }
    abrir(campo, { foco: esHora }); // en una fecha el foco se queda en el campo, para poder escribirla
  }, true);

  document.addEventListener('keydown', (e) => {
    if (abierta && e.key === 'Escape') {
      e.preventDefault(); // solo cierra la ventana, no el panel ni el <dialog> donde está
      e.stopPropagation();
      cerrar({ devolverFoco: true });
      return;
    }
    const campo = campoDe(e);
    if (!campo || campo.matches(':disabled, [readonly]')) return;
    const esHora = tipoDe(campo) === 'hora';
    if (esHora && /^\d$/.test(e.key)) { // escribir la hora directo sobre el campo
      e.preventDefault();
      abrir(campo, { foco: false });
      const texto = abierta.caja.querySelector('input');
      texto.value = e.key;
      texto.focus();
    } else if ((e.key === 'ArrowDown' && (e.altKey || esHora)) || e.key === 'F4' || (e.key === ' ' && !esHora)) {
      e.preventDefault();
      abrir(campo, { foco: true });
    }
  }, true);

  const afuera = (e) => abierta && !abierta.caja.contains(e.target) && !abierta.campo.contains(e.target);
  document.addEventListener('pointerdown', (e) => { if (afuera(e)) cerrar(); }, true);
  document.addEventListener('focusin', (e) => { if (afuera(e)) cerrar(); }, true);
  document.addEventListener('scroll', (e) => { if (abierta && !abierta.caja.contains(e.target)) colocar(); }, true);
  addEventListener('resize', () => cerrar());

  // Mientras se escribe la fecha, el calendario la sigue
  document.addEventListener('input', (e) => {
    if (abierta?.campo !== e.target || abierta.tipo === 'hora' || !valorDe(abierta)) return;
    abierta.mes = valorDe(abierta).slice(0, 7);
    pintar();
  }, true);

  // Las pantallas cambian la hora con campo.value = '13:00': el texto del botón se pone al día solo
  new MutationObserver((cambios) => {
    for (const { target } of cambios) if (target.matches('[data-hora]')) target.firstElementChild.textContent = textoHora(target.value);
  }).observe(document.documentElement, { subtree: true, attributes: true, attributeFilter: ['value'] });
}
