/**
 * agendaController.js — Ligia Manzano Salón
 * Agenda del día: una columna por estilista, filas de 15 min, panel derecho con el detalle de la cita
 * y el formulario de nueva cita / reprogramar. Las reglas están en utils/agenda.js y la API en services/agendaService.js.
 *
 * URL: agenda.html?fecha=2026-11-30 (día a ver) y agenda.html?idCliente=5 (abre "Nueva cita" con esa clienta)
 */
import '../utils/estilos.js'; // tamaños y posiciones de la grilla (la CSP bloquea style="…")
import { montarLayout } from '../utils/layout.js';
import { obtenerSesion } from '../utils/session.js';
import { icono } from '../utils/icons.js';
import { escapar, dinero, duracion, fechaIso, fechaLarga } from '../utils/formato.js';
import { hora12, DIAS } from '../utils/horario.js';
import { campo, entrada, aviso, mostrarErrores } from '../utils/formulario.js';
import { campoHora } from '../utils/selectores.js';
import { crearPanel, htmlCabecera, htmlError, htmlExito } from '../utils/panel.js';
import { minutos, aHora, horaDe, instante, diaSemana, trabaja, estilistasPara, encadenar, revisarCita, filaGrilla, filas } from '../utils/agenda.js';
import { obtenerAgenda, crearCita, reprogramarCita, cambiarEstadoCita } from '../services/agendaService.js';
import { listarServicios } from '../services/serviciosService.js';
import { listarClientes, obtenerCliente } from '../services/clientesService.js';

const EDITAN = ['ADMINISTRADOR', 'RECEPCIONISTA']; // el auditor solo ve (la API también responde 403)
const puedeEditar = EDITAN.includes(obtenerSesion()?.usuario.rol);
const sesion = montarLayout(puedeEditar ? { accion: { id: 'btn-nueva', texto: 'Nueva cita', icono: 'mas' } } : {});

const $ = (id) => document.getElementById(id);
const principal = $('principal');
const panelEl = $('panel');
const SIN_CAMBIOS = 'Hay cambios sin guardar. ¿Salir sin guardar?';
const PASO = 15;     // minutos por fila de la grilla
const FILA_REM = 1.25; // alto de una fila (rem)

const estado = {
  fecha: '', agenda: null, servicios: [], idCita: null, form: null, sucio: false,
  peticion: 0, peticionClientes: 0, uid: 0, enviando: false, resultados: [],
};

/** estado → [texto, clase de la insignia, clase del bloque en la grilla] */
const ESTADOS = {
  AGENDADA: ['Agendada', 'insignia-aviso', 'border-borde-fuerte bg-fondo-superficie'],
  EN_CURSO: ['En curso', 'insignia-error', 'border-rojo-600 bg-rojo-50'],
  ATENDIDA: ['Atendida', 'insignia-ok', 'border-neutro-200 bg-neutro-100 text-texto-secundario'],
  NO_VINO: ['No se presentó', 'insignia-apagada', 'border-dashed border-aviso-300 bg-aviso-50'],
  CANCELADA: ['Cancelada', 'insignia-apagada', ''],
};

const nombreCompleto = (c) => [c.nombre, c.apellido].filter(Boolean).join(' ');
const diaTexto = (f) => `${DIAS[diaSemana(f) - 1]} ${fechaLarga(f)}`;
/** '14:30' → '2:30' (la grilla ya dice la mañana y la tarde en el panel). */
const corta = (hhmm) => hora12(hhmm).replace(/\s*(a\. m\.|p\. m\.|m\.)$/, '');
const rango = (a, b) => `${hora12(horaDe(a))} a ${hora12(horaDe(b))}`;
const citaPorId = (id) => estado.agenda?.citas.find((c) => c.idCita === Number(id));

const panel = crearPanel({
  panel: panelEl,
  fondo: $('fondo-panel'),
  vacio: `${icono('usuario', 'mx-auto mb-3 size-8 text-texto-deshabilitado')}<p>Toque una cita para ver su detalle.</p>`,
  alCerrar: () => {
    if (estado.sucio && !confirm(SIN_CAMBIOS)) return false;
    estado.sucio = false;
    estado.form = null;
    estado.idCita = null;
    marcarSeleccion();
    return true;
  },
});

// --- Calendario ------------------------------------------------------------------

function marcarSeleccion() {
  for (const b of document.querySelectorAll('[data-accion="cita"]')) {
    if (Number(b.dataset.id) === estado.idCita) b.setAttribute('aria-current', 'true');
    else b.removeAttribute('aria-current');
  }
}

const CLASE_BLOQUE = 'relative flex min-w-0 cursor-pointer flex-col overflow-hidden rounded-chico border px-1.5 py-0.5 text-left text-xs leading-tight hover:brightness-95 aria-[current=true]:ring-2 aria-[current=true]:ring-neutro-900';

function etiquetaServicio(c, s) {
  return `${hora12(horaDe(s.inicio))}, ${nombreCompleto(c.cliente)}, ${s.nombreServicio}, ${ESTADOS[c.estado][0]}`;
}

function htmlBloque(c, s, fila, n) {
  const corto = n <= 2;
  return `<button type="button" data-accion="cita" data-id="${c.idCita}" aria-label="${escapar(etiquetaServicio(c, s))}"
    class="${CLASE_BLOQUE} col-start-1 ${ESTADOS[c.estado][2]}" data-estilo="grid-row:${fila} / span ${n}">
    ${corto
      ? `<span class="truncate"><b class="font-semibold">${escapar(c.cliente.nombre)}</b> · ${escapar(s.nombreServicio)}</span>`
      : `<span class="tabular-nums">${corta(horaDe(s.inicio))}</span><b class="truncate font-semibold">${escapar(nombreCompleto(c.cliente))}</b><span class="truncate">${escapar(s.nombreServicio)}</span>`}
  </button>`;
}

/** Tramos de filas donde la estilista no trabaja → [[filaInicial, cuántas], ...]. */
function tramosFuera(e, abre, total) {
  const tramos = [];
  for (let i = 0; i < total; i++) {
    const m = abre + i * PASO;
    if (trabaja(e, aHora(m), aHora(m + PASO))) continue;
    const ultimo = tramos.at(-1);
    if (ultimo && ultimo[0] + ultimo[1] === i + 1) ultimo[1] += 1;
    else tramos.push([i + 1, 1]);
  }
  return tramos;
}

function pintarCalendario() {
  const { horario, estilistas, citas } = estado.agenda;
  const cont = $('calendario');
  if (!horario.abierto) {
    cont.innerHTML = `<div class="tarjeta rounded-grande px-4 py-10 text-center text-texto-secundario">${icono('candado', 'mx-auto mb-2 size-6')}<p>El salón está cerrado este día.</p></div>`;
    return;
  }
  if (!estilistas.length) {
    cont.innerHTML = '<div class="tarjeta rounded-grande px-4 py-10 text-center text-texto-secundario"><p>Ninguna estilista trabaja este día.</p></div>';
    return;
  }
  const abre = minutos(horario.horaAbre);
  const total = filas(horario.horaAbre, horario.horaCierra, PASO);
  const columnas = `grid-template-columns:4rem repeat(${estilistas.length},minmax(9rem,1fr));min-width:${4 + 9 * estilistas.length}rem`;

  const cabeceras = estilistas.map((e) => `<div class="flex items-center gap-2 border-l border-borde-default px-2 py-2">
    <span class="ini" aria-hidden="true">${escapar(e.nombre.split(' ').map((p) => p[0]).slice(0, 2).join(''))}</span><b class="truncate text-15 font-semibold">${escapar(e.nombre)}</b></div>`).join('');

  const etiquetas = [];
  for (let m = Math.ceil(abre / 60) * 60; m < minutos(horario.horaCierra); m += 60) {
    etiquetas.push(`<span class="col-start-1 -translate-y-2 self-start pr-2 text-right text-xs text-texto-secundario" data-estilo="grid-row:${filaGrilla(aHora(m), horario.horaAbre, PASO)}">${corta(aHora(m))}</span>`);
  }

  const columnasHtml = estilistas.map((e) => {
    const fuera = tramosFuera(e, abre, total).map(([f, n]) => `<div class="col-start-1 bg-neutro-200/70" aria-hidden="true" data-estilo="grid-row:${f} / span ${n}"></div>`).join('');
    const bloques = citas.filter((c) => c.estado !== 'CANCELADA').flatMap((c) => c.servicios
      .filter((s) => s.idEmpleado === e.idEmpleado)
      .map((s) => htmlBloque(c, s, filaGrilla(horaDe(s.inicio), horario.horaAbre, PASO), Math.max(1, filas(horaDe(s.inicio), horaDe(s.fin), PASO)))));
    return `<div class="grid border-l border-borde-default bg-[linear-gradient(to_bottom,var(--color-neutro-100)_1px,transparent_1px)] bg-[length:100%_5rem]" data-estilo="grid-template-rows:repeat(${total},${FILA_REM}rem)">${fuera}${bloques.join('')}</div>`;
  }).join('');

  // línea de "ahora" (solo si se mira hoy y el salón está abierto)
  const ahora = new Date();
  const minAhora = ahora.getHours() * 60 + ahora.getMinutes();
  const linea = estado.fecha === fechaIso() && minAhora >= abre && minAhora <= abre + total * PASO
    ? `<div class="pointer-events-none absolute right-0 left-16 z-10 border-t-2 border-rojo-600" aria-hidden="true" data-estilo="top:${((minAhora - abre) / PASO) * FILA_REM}rem"><span class="absolute -top-2.5 -left-1 size-2 rounded-full bg-rojo-600"></span></div>`
    : '';

  cont.innerHTML = `<div class="tarjeta overflow-x-auto rounded-grande">
    <div class="sticky top-0 z-10 grid border-b border-borde-default bg-fondo-superficie" data-estilo="${columnas}"><div></div>${cabeceras}</div>
    <div class="relative grid pt-2" data-estilo="${columnas}"><div class="grid" data-estilo="grid-template-rows:repeat(${total},${FILA_REM}rem)">${etiquetas.join('')}</div>${columnasHtml}${linea}</div>
  </div>`;
  marcarSeleccion();
}

/** Botón-etiqueta de una cita fuera de la grilla (sin estilista o cancelada). */
function chipCita(c, s) {
  const quien = s?.empleado ? ` · ${escapar(s.empleado)}` : '';
  const texto = s ? `${escapar(nombreCompleto(c.cliente))}, ${escapar(s.nombreServicio)} a las ${hora12(horaDe(s.inicio))}${quien}` : `${escapar(nombreCompleto(c.cliente))} (${hora12(horaDe(c.inicio))})`;
  return `<button type="button" data-accion="cita" data-id="${c.idCita}" class="cursor-pointer rounded-chico border border-borde-fuerte bg-fondo-superficie px-2 py-1 text-left text-sm hover:bg-fondo-sutil aria-[current=true]:ring-2 aria-[current=true]:ring-neutro-900">${texto}</button>`;
}

function pintarEncabezado() {
  const { citas, estilistas } = estado.agenda;
  const vivas = citas.filter((c) => c.estado !== 'CANCELADA');
  const n = (e) => vivas.filter((c) => c.estado === e).length;
  $('titulo-fecha').textContent = diaTexto(estado.fecha);
  $('fecha').value = estado.fecha;
  document.querySelector('[data-accion="hoy"]').setAttribute('aria-pressed', String(estado.fecha === fechaIso()));
  $('resumen').textContent = vivas.length
    ? `${vivas.length} ${vivas.length === 1 ? 'cita' : 'citas'} · ${n('EN_CURSO')} en curso · ${n('AGENDADA')} pendientes · ${n('ATENDIDA')} atendidas`
    : 'No hay citas este día.';

  // servicios sin estilista (o con una que hoy no tiene columna)
  const columna = new Set(estilistas.map((e) => e.idEmpleado));
  const sueltos = vivas.flatMap((c) => c.servicios.filter((s) => !columna.has(s.idEmpleado)).map((s) => chipCita(c, s)));
  $('avisos').innerHTML = sueltos.length
    ? `<div class="aviso aviso-aviso flex-wrap items-center">${icono('advertencia')}<b class="font-semibold">Sin asignar (${sueltos.length}):</b><span class="flex flex-wrap gap-2 text-texto-principal">${sueltos.join('')}</span></div>`
    : '';

  const canceladas = citas.filter((c) => c.estado === 'CANCELADA');
  $('canceladas').innerHTML = canceladas.length
    ? `<details class="text-sm"><summary class="cursor-pointer font-semibold text-texto-secundario">Canceladas (${canceladas.length})</summary><div class="mt-2 flex flex-wrap gap-2">${canceladas.map((c) => chipCita(c)).join('')}</div></details>`
    : '';
}

function pintar() {
  pintarEncabezado();
  pintarCalendario();
  marcarSeleccion();
}

// --- Datos -----------------------------------------------------------------------

/** Pide el día. Si se pasa `fecha` cambia de día (y la deja en la URL). */
async function cargarDia(fecha = estado.fecha) {
  const id = ++estado.peticion;
  const url = new URL(location.href);
  url.searchParams.set('fecha', fecha);
  history.replaceState(null, '', url);
  try {
    const agenda = await obtenerAgenda(fecha);
    if (id !== estado.peticion) return false;
    estado.fecha = fecha;
    estado.agenda = agenda;
    pintar();
    return true;
  } catch (error) {
    if (id !== estado.peticion) return false;
    $('calendario').innerHTML = aviso('aviso-error', 'alerta', error.message);
    return false;
  }
}

function irA(fecha) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || fecha === estado.fecha) return;
  if (estado.sucio && !confirm(SIN_CAMBIOS)) { $('fecha').value = estado.fecha; return; }
  estado.sucio = false;
  panel.cerrar();
  cargarDia(fecha);
}

// --- Detalle de la cita ----------------------------------------------------------

function mostrarDetalle(idCita, { exito = '', error = '' } = {}) {
  const c = citaPorId(idCita);
  if (!c) return panel.cerrar();
  estado.idCita = c.idCita;
  estado.form = null;
  estado.sucio = false;
  marcarSeleccion();
  panel.abrir();
  panelEl.setAttribute('aria-label', 'Detalle de la cita');

  const [textoEstado, claseInsignia] = ESTADOS[c.estado];
  const cobrable = (c.estado === 'AGENDADA' || c.estado === 'EN_CURSO') && !c.idVenta;
  // La API (8 dic): «Llegó» solo el mismo día; «No se presentó» no antes del día; no se mueve a un día que ya pasó
  const hoy = fechaIso();
  const agendada = c.estado === 'AGENDADA';
  const acciones = !puedeEditar ? '' : [
    cobrable ? `<a class="btn btn-primario w-full" href="pos.html?idCita=${c.idCita}">Cobrar cita</a>` : '',
    agendada && estado.fecha === hoy ? '<button type="button" class="btn btn-secundario w-full" data-accion="estado" data-estado="EN_CURSO">Llegó</button>' : '',
    agendada && estado.fecha >= hoy ? '<button type="button" class="btn btn-secundario w-full" data-accion="reprogramar">Reprogramar</button>' : '',
    agendada && estado.fecha <= hoy ? '<button type="button" class="btn btn-secundario w-full" data-accion="estado" data-estado="NO_VINO">No se presentó</button>' : '',
    c.estado === 'AGENDADA' || c.estado === 'EN_CURSO' ? '<button type="button" class="btn btn-secundario w-full text-estado-error" data-accion="estado" data-estado="CANCELADA">Cancelar cita</button>' : '',
  ].join('');
  const tel = String(c.cliente.telefono ?? '');

  panelEl.innerHTML = `
    ${htmlCabecera(nombreCompleto(c.cliente), `${diaTexto(estado.fecha)} · ${rango(c.inicio, c.fin)}`, { antes: `<span class="insignia ${claseInsignia} mb-1.5">${textoEstado}</span>` })}
    ${exito ? htmlExito(exito) : ''}${error ? `${htmlError(error)}<div class="h-4"></div>` : ''}
    ${c.cliente.alergias ? `<div class="aviso aviso-aviso mx-6 text-texto-principal">${icono('advertencia', 'text-estado-aviso')}<div><b class="block font-semibold">Alergia registrada</b>${escapar(c.cliente.alergias)}</div></div><div class="h-4"></div>` : ''}
    <dl class="datos">
      <dt>Teléfono</dt><dd>${tel ? `<a class="underline-offset-2 hover:underline" href="tel:${escapar(tel.replace(/[^\d+]/g, ''))}">${escapar(tel)}</a>` : '—'}</dd>
      ${c.notas ? `<dt>Notas</dt><dd>${escapar(c.notas)}</dd>` : ''}
    </dl>
    <div class="separa"></div>
    <h3 class="panel-titulo px-6">Servicios</h3>
    <ul class="flex flex-col gap-3 px-6 text-15">
      ${c.servicios.map((s) => `<li><b class="font-semibold">${escapar(s.nombreServicio)}</b> <span class="text-texto-secundario tabular-nums">· ${dinero(s.precio)}</span>
        <span class="block text-sm text-texto-secundario">${escapar(s.empleado ?? 'Sin asignar')} · ${rango(s.inicio, s.fin)}</span></li>`).join('')}
    </ul>
    ${c.idVenta ? `<p class="mx-6 mt-4 text-sm text-texto-secundario">Ya está cobrada.</p>` : ''}
    ${acciones ? `<div class="mt-auto flex flex-col gap-2 p-6">${acciones}</div>` : ''}`;
  panel.enfocarTitulo(true);
}

async function cambiarEstado(nuevo) {
  const c = citaPorId(estado.idCita);
  if (!c) return;
  if (nuevo === 'CANCELADA' && !confirm(`¿Cancelar la cita de ${nombreCompleto(c.cliente)}? El horario queda libre.`)) return;
  const textos = { EN_CURSO: 'La clienta llegó: la cita está en curso.', NO_VINO: 'Se marcó que no se presentó.', CANCELADA: 'La cita se canceló.' };
  try {
    await cambiarEstadoCita(c.idCita, nuevo);
    await cargarDia();
    mostrarDetalle(c.idCita, { exito: textos[nuevo] });
  } catch (error) {
    await cargarDia(); // por si otra persona la cambió
    mostrarDetalle(c.idCita, { error: error.message });
  }
}

// --- Formulario (nueva cita / reprogramar) ---------------------------------------

const nuevaLinea = (o = {}) => ({ uid: ++estado.uid, idServicio: '', idEmpleado: '', hora: '', duracionMin: '', auto: false, ...o });
const servicioDe = (id) => estado.servicios.find((s) => s.idServicio === Number(id));
const HORA_OK = /^\d{2}:\d{2}$/;

/** Las que hacen el servicio y trabajan ese tramo; sin hora o duración todavía, las que lo hacen. La elegida siempre se queda. */
function estilistasDe(l) {
  const { estilistas } = estado.agenda;
  const s = servicioDe(l.idServicio);
  const dur = Number(l.duracionMin);
  let lista = estilistas;
  if (s) {
    const fin = HORA_OK.test(l.hora) && dur > 0 ? minutos(l.hora) + dur : null;
    lista = fin && fin < 24 * 60
      ? estilistasPara(s.idEspecialidad, estilistas, l.hora, aHora(fin))
      : estilistas.filter((e) => e.especialidades.includes(s.idEspecialidad));
  }
  const elegida = estilistas.find((e) => e.idEmpleado === Number(l.idEmpleado));
  return elegida && !lista.includes(elegida) ? [...lista, elegida] : lista;
}

const opcionesEstilista = (l) => `<option value="">Sin asignar</option>${estilistasDe(l).map((e) => `<option value="${e.idEmpleado}" ${e.idEmpleado === Number(l.idEmpleado) ? 'selected' : ''}>${escapar(e.nombre)}</option>`).join('')}`;
const ayudaDuracion = (l) => (servicioDe(l.idServicio) ? `Sugerida: ${duracion(servicioDe(l.idServicio).duracionMin)}` : '');

/** Las líneas sin hora escrita arrancan donde termina la anterior. */
function encadenarLineas() {
  const ls = estado.form.lineas;
  const copia = ls.map((l) => ({ ...l, hora: l.auto ? '' : l.hora, duracionMin: Number(l.duracionMin) || 0 }));
  encadenar(copia).forEach((c, i) => { if (ls[i].auto) ls[i].hora = HORA_OK.test(c.hora ?? '') ? c.hora : ''; });
}

/** Pone en los campos lo que cambió por otro campo (horas encadenadas, estilistas posibles, ayuda). Sin volver a dibujar. */
function sincronizarLineas() {
  encadenarLineas();
  for (const [i, l] of estado.form.lineas.entries()) {
    const set = (id, valor) => { const el = $(id); if (el && el.value !== String(valor)) el.value = valor; };
    set(`f-inicio-${i}`, l.hora);
    set(`f-duracion-${i}`, l.duracionMin);
    if ($(`ayuda-duracion-${i}`)) $(`ayuda-duracion-${i}`).textContent = ayudaDuracion(l);
    if ($(`f-empleado-${i}`)) $(`f-empleado-${i}`).innerHTML = opcionesEstilista(l);
  }
}

function htmlLinea(l, i, total) {
  const opcionesServicio = `<option value="">Elija un servicio…</option>${estado.servicios.map((s) => `<option value="${s.idServicio}" ${s.idServicio === Number(l.idServicio) ? 'selected' : ''}>${escapar(s.nombreServicio)}</option>`).join('')}`;
  const dato = (k) => `data-campo-linea="${k}" data-uid="${l.uid}"`;
  const { horaAbre, horaCierra } = estado.agenda.horario;
  return `<div class="flex flex-col gap-3 rounded-medio border border-borde-default p-3" role="group" aria-label="Servicio ${i + 1}">
    <div class="flex items-center"><b class="text-sm font-semibold">Servicio ${i + 1}</b>
      ${total > 1 ? `<button type="button" class="ml-auto grid size-8 cursor-pointer place-items-center rounded-chico text-texto-secundario hover:bg-fondo-sutil" data-accion="quitar-linea" data-uid="${l.uid}" aria-label="Quitar el servicio ${i + 1}">${icono('cerrar', 'size-4')}</button>` : ''}</div>
    ${campo({ nombre: `servicio-${i}`, columna: `servicio-${i}`, etiqueta: 'Servicio', obligatorio: true,
      control: `<select id="f-servicio-${i}" name="servicio-${i}" ${dato('servicio')}>${opcionesServicio}</select>` })}
    ${campo({ nombre: `empleado-${i}`, columna: `empleado-${i}`, etiqueta: 'Estilista',
      control: `<select id="f-empleado-${i}" name="empleado-${i}" ${dato('empleado')}>${opcionesEstilista(l)}</select>` })}
    <div class="grid grid-cols-2 gap-3">
      ${campo({ nombre: `inicio-${i}`, columna: `inicio-${i}`, etiqueta: 'Hora', obligatorio: true,
        control: campoHora({ nombre: `inicio-${i}`, valor: l.hora, min: horaAbre?.slice(0, 5), max: horaCierra && aHora(minutos(horaCierra) - 15), extra: dato('inicio') }) })}
      ${campo({ nombre: `duracion-${i}`, columna: `duracion-${i}`, etiqueta: 'Duración (min)', obligatorio: true, ayuda: escapar(ayudaDuracion(l)),
        control: entrada(`duracion-${i}`, l.duracionMin, `type="number" inputmode="numeric" min="5" max="600" step="5" ${dato('duracion')}`) })}
    </div>
  </div>`;
}

function htmlCliente(f) {
  if (f.cliente) {
    return `<div data-campo="cliente"><span class="campo-etiqueta">Clienta</span>
      <div class="flex items-center gap-3 rounded-medio border border-borde-default px-3 py-2">
        <span class="ini" aria-hidden="true">${escapar(nombreCompleto(f.cliente).split(' ').map((p) => p[0]).slice(0, 2).join(''))}</span>
        <span class="min-w-0 flex-1 leading-snug"><b class="block truncate text-15 font-semibold">${escapar(nombreCompleto(f.cliente))}</b><span class="text-sm text-texto-secundario">${escapar(f.cliente.telefono ?? '')}</span></span>
        ${f.idCita ? '' : '<button type="button" name="cliente" class="cursor-pointer text-sm font-semibold underline underline-offset-2" data-accion="cliente-quitar">Cambiar</button>'}
      </div><p class="campo-error hidden" id="error-cliente"></p></div>`;
  }
  return `${campo({ nombre: 'cliente', columna: 'cliente', etiqueta: 'Clienta', obligatorio: true,
    control: `${icono('buscar')}${entrada('cliente', '', 'type="search" autocomplete="off" placeholder="Nombre o teléfono"')}` })}
    <ul id="resultados-cliente" class="-mt-3 flex flex-col"></ul>`;
}

function pintarForm() {
  const f = estado.form;
  panelEl.innerHTML = `
    <form id="form-cita" data-ayuda="agendar-una-cita-nueva" class="flex min-h-0 flex-1 flex-col" novalidate>
      ${htmlCabecera(f.idCita ? 'Reprogramar cita' : 'Nueva cita', diaTexto(estado.fecha))}
      <div id="error-general" class="aviso aviso-error mx-6 mb-4 hidden" role="alert"></div>
      <div class="flex flex-col gap-4 px-6 pb-4">
        ${htmlCliente(f)}
        ${f.lineas.map((l, i) => htmlLinea(l, i, f.lineas.length)).join('')}
        <div data-campo="servicios">
          <button type="button" name="servicios" class="btn btn-secundario w-full" data-accion="agregar-linea">${icono('mas')}Agregar servicio</button>
          <p class="campo-error hidden" id="error-servicios"></p>
        </div>
        ${campo({ nombre: 'notas', columna: 'notas', etiqueta: 'Notas',
          control: `<textarea id="f-notas" name="notas" maxlength="300" rows="2">${escapar(f.notas)}</textarea>` })}
      </div>
      <div class="mt-auto grid grid-cols-2 gap-3 border-t border-borde-default p-6">
        <button type="button" class="btn btn-secundario" data-accion="cancelar-form">Cancelar</button>
        <button type="submit" class="btn btn-primario" ${estado.enviando ? 'disabled' : ''}>${f.idCita ? 'Guardar cambios' : 'Agendar cita'}</button>
      </div>
    </form>`;
}

/** Abre el formulario. `cita` = reprogramar esa cita; `cliente` = clienta ya elegida. */
function mostrarForm({ cita = null, cliente = null } = {}) {
  estado.idCita = cita?.idCita ?? null;
  estado.sucio = false;
  estado.form = cita
    ? {
      idCita: cita.idCita, cliente: cita.cliente, notas: cita.notas ?? '',
      lineas: cita.servicios.map((s) => nuevaLinea({
        idServicio: s.idServicio, idEmpleado: s.idEmpleado ?? '', hora: horaDe(s.inicio),
        duracionMin: minutos(horaDe(s.fin)) - minutos(horaDe(s.inicio)),
      })),
    }
    : { idCita: null, cliente, notas: '', lineas: [nuevaLinea()] };
  marcarSeleccion();
  panel.abrir();
  panelEl.setAttribute('aria-label', cita ? 'Reprogramar cita' : 'Nueva cita');
  pintarForm();
  if (!cita && !cliente) $('f-cliente').focus();
  else panel.enfocarTitulo(true);
}

function agregarLinea() {
  estado.form.lineas.push(nuevaLinea({ auto: true }));
  encadenarLineas();
  estado.sucio = true;
  pintarForm();
  $(`f-servicio-${estado.form.lineas.length - 1}`).focus();
}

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
        : '<li class="px-3 py-2 text-sm text-texto-secundario">No hay clientas con ese nombre o teléfono.</li>';
      // se guardan para poder elegirlas sin pedir la ficha otra vez
      estado.resultados = contenido;
    } catch {
      if (id === estado.peticionClientes && $('resultados-cliente')) $('resultados-cliente').innerHTML = '<li class="px-3 py-2 text-sm text-estado-error">No se pudo buscar. Inténtelo de nuevo.</li>';
    }
  }, 250);
}

function elegirCliente(id) {
  const c = estado.resultados.find((x) => x.idCliente === id);
  if (!c) return;
  estado.form.cliente = c;
  estado.sucio = true;
  pintarForm();
  $('f-servicio-0').focus();
}

const lineasParaRevisar = () => estado.form.lineas.map((l) => ({
  idServicio: Number(l.idServicio) || null, idEmpleado: l.idEmpleado ? Number(l.idEmpleado) : null, hora: l.hora, duracionMin: Number(l.duracionMin),
}));

function errorGeneral(texto) {
  const caja = $('error-general');
  caja.innerHTML = `${icono('alerta')}<p>${escapar(texto)}</p>`;
  caja.classList.remove('hidden');
}

/** Pinta los errores por campo; los que no tienen dónde (clave desconocida) van arriba, en texto. */
function mostrarCampos(form, campos) {
  $('error-general').classList.add('hidden');
  mostrarErrores(form, campos);
  const sueltos = Object.entries(campos).filter(([k]) => !form.querySelector(`#error-${k}`) || !form.elements[k]).map(([, v]) => v);
  if (sueltos.length) errorGeneral(sueltos.join(' '));
}

async function guardar(form) {
  if (estado.enviando) return;
  const f = estado.form;
  const lineas = lineasParaRevisar();
  const { horario, estilistas, citas } = estado.agenda;
  const { campos } = revisarCita({ cliente: f.cliente, lineas, fecha: estado.fecha, horario, estilistas, citas, servicios: estado.servicios, idCita: f.idCita, hoy: fechaIso() });
  mostrarCampos(form, campos);
  if (Object.keys(campos).length) return;

  const cuerpo = {
    idCliente: f.cliente.idCliente,
    notas: f.notas.trim() || null,
    servicios: lineas.map((l) => ({
      idServicio: l.idServicio, idEmpleado: l.idEmpleado,
      inicio: instante(estado.fecha, l.hora), fin: instante(estado.fecha, aHora(minutos(l.hora) + l.duracionMin)),
    })),
  };
  estado.enviando = true;
  form.querySelector('[type="submit"]').disabled = true;
  try {
    const cita = f.idCita ? await reprogramarCita(f.idCita, cuerpo) : await crearCita(cuerpo);
    estado.enviando = false;
    estado.sucio = false;
    await cargarDia();
    mostrarDetalle(cita.idCita, { exito: f.idCita ? 'La cita se reprogramó.' : 'La cita quedó agendada.' });
  } catch (error) {
    estado.enviando = false;
    form.querySelector('[type="submit"]').disabled = false;
    if (error.detalle?.campos) mostrarCampos(form, error.detalle.campos);
    else errorGeneral(error.message);
  }
}

// --- Eventos ---------------------------------------------------------------------

const ACCIONES = {
  cita: (b) => {
    if (estado.sucio && !confirm(SIN_CAMBIOS)) return;
    panel.abrir(b);
    mostrarDetalle(Number(b.dataset.id));
  },
  cerrar: () => panel.cerrar(),
  estado: (b) => cambiarEstado(b.dataset.estado),
  reprogramar: () => mostrarForm({ cita: citaPorId(estado.idCita) }),
  'cancelar-form': () => {
    if (estado.sucio && !confirm(SIN_CAMBIOS)) return;
    estado.sucio = false;
    if (estado.form?.idCita) mostrarDetalle(estado.form.idCita);
    else panel.cerrar();
  },
  'agregar-linea': agregarLinea,
  'quitar-linea': (b) => {
    estado.form.lineas = estado.form.lineas.filter((l) => l.uid !== Number(b.dataset.uid));
    encadenarLineas();
    estado.sucio = true;
    pintarForm();
  },
  'cliente-elegir': (b) => elegirCliente(Number(b.dataset.id)),
  'cliente-quitar': () => { estado.form.cliente = null; pintarForm(); $('f-cliente').focus(); },
  'dia-anterior': () => irA(fechaIso(estado.fecha, -1)),
  'dia-siguiente': () => irA(fechaIso(estado.fecha, 1)),
  hoy: () => irA(fechaIso()),
};

principal.addEventListener('click', (e) => {
  const boton = e.target.closest('[data-accion]');
  if (boton && !boton.disabled) ACCIONES[boton.dataset.accion]?.(boton);
});

panelEl.addEventListener('submit', (e) => {
  e.preventDefault();
  if (e.target.id === 'form-cita') guardar(e.target);
});

panelEl.addEventListener('input', (e) => {
  const t = e.target;
  if (!estado.form) return;
  estado.sucio = true;
  if (t.id === 'f-cliente') return buscarClientes(t.value);
  if (t.id === 'f-notas') { estado.form.notas = t.value; return; }
  const l = estado.form.lineas.find((x) => x.uid === Number(t.dataset.uid));
  if (!l) return;
  if (t.dataset.campoLinea === 'inicio') { l.hora = t.value; l.auto = false; }
  else if (t.dataset.campoLinea === 'duracion') l.duracionMin = t.value;
  else return;
  sincronizarLineas();
});

panelEl.addEventListener('change', (e) => {
  const t = e.target;
  const l = estado.form?.lineas.find((x) => x.uid === Number(t.dataset.uid));
  if (!l) return;
  estado.sucio = true;
  if (t.dataset.campoLinea === 'servicio') {
    l.idServicio = t.value;
    const s = servicioDe(t.value);
    if (s) l.duracionMin = s.duracionMin; // la sugerida; se puede cambiar
  } else if (t.dataset.campoLinea === 'empleado') l.idEmpleado = t.value;
  sincronizarLineas();
});

$('fecha').addEventListener('change', (e) => irA(e.target.value));
$('btn-nueva')?.addEventListener('click', (e) => {
  if (estado.sucio && !confirm(SIN_CAMBIOS)) return;
  panel.abrir(e.currentTarget);
  mostrarForm();
});

// --- Arranque --------------------------------------------------------------------

for (const [accion, nombre] of [['dia-anterior', 'izquierda'], ['dia-siguiente', 'derecha']]) {
  document.querySelector(`[data-accion="${accion}"]`).innerHTML = icono(nombre);
}

async function iniciar() {
  const params = new URLSearchParams(location.search);
  const fecha = /^\d{4}-\d{2}-\d{2}$/.test(params.get('fecha') ?? '') ? params.get('fecha') : fechaIso();
  $('calendario').innerHTML = '<p class="py-8 text-center text-texto-secundario" role="status">Cargando la agenda…</p>';
  try {
    estado.servicios = (await listarServicios()).servicios.filter((s) => s.activo);
  } catch (error) {
    $('calendario').innerHTML = aviso('aviso-error', 'alerta', error.message);
    return;
  }
  if (!(await cargarDia(fecha))) return;

  const idCliente = Number(params.get('idCliente'));
  if (idCliente && puedeEditar) {
    const cliente = await obtenerCliente(idCliente).catch(() => null);
    mostrarForm({ cliente });
    const url = new URL(location.href);
    url.searchParams.delete('idCliente');
    history.replaceState(null, '', url);
  } else if (params.get('nueva') === '1' && puedeEditar) {
    // Desde el inicio: agenda.html?nueva=1 abre "Nueva cita"
    mostrarForm({});
    const url = new URL(location.href);
    url.searchParams.delete('nueva');
    history.replaceState(null, '', url);
  }
}

if (sesion) iniciar();
