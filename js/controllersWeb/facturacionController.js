/**
 * facturacionController.js — Ligia Manzano Salón
 * Documentos tributarios (facturas, créditos fiscales, notas de crédito) de un día, de varios días o de una búsqueda, con un panel
 * derecho para el detalle, anular, nota de crédito, contingencia y corregir un rechazado.
 * Las reglas están en utils/dte.js y la API en services/facturacionService.js.
 *
 * URL: facturacion.html?fecha=2026-11-30 | ?desde=2026-11-01&hasta=2026-11-30, &id=412&buscar=ana  (todo opcional; `id` abre el detalle)
 */
import '../utils/estilos.js'; // la CSP bloquea style="…"
import { montarLayout } from '../utils/layout.js';
import { obtenerSesion } from '../utils/session.js';
import { icono } from '../utils/icons.js';
import { escapar, dinero, fechaIso, fechaLarga, fechaCorta, fechaHora } from '../utils/formato.js';
import { hora12, DIAS } from '../utils/horario.js';
import { diaSemana } from '../utils/agenda.js';
import { campo, entrada, aviso, mostrarErrores } from '../utils/formulario.js';
import { crearPanel, htmlCabecera, htmlError, htmlExito } from '../utils/panel.js';
import { descargar } from '../utils/xlsx.js';
import { FECHA, moverRango, ajustarRango, rangoDeUrl, textoRango, esHoy } from '../utils/rangoFechas.js';
import {
  NOMBRE_DTE, ESTADO_DTE, TIPO_DOCUMENTO, TIPO_CONTINGENCIA, TIPO_ANULACION, documentoParaFormulario,
  numeroCorto, urlConsulta, conteos, filtrar, calcularNotaCredito, revisarAnulacion, revisarNotaCredito, rechazoVencido, seEmiteDeNuevo, NC_VENCIDA,
} from '../utils/dte.js';
import {
  listarDtes, obtenerDte, invalidarDte, emitirNotaCredito, enviarCorreoDte, reenviarDte, emitirNuevoDte, reintentarContingencia,
} from '../services/facturacionService.js';
import { listarClientes, obtenerCliente } from '../services/clientesService.js';

const rol = obtenerSesion()?.usuario.rol;
const puedeAnular = rol === 'RECEPCIONISTA'; // el salón, 2 dic: solo Karla, la recepcionista, anula (dio su nombre y DUI)
const puedeNotaCredito = ['ADMINISTRADOR', 'CONTADOR'].includes(rol); // el contador hace todo menos anular (el salón, 25 dic)
const puedeOperar = ['ADMINISTRADOR', 'RECEPCIONISTA', 'CONTADOR'].includes(rol); // correo, reenviar, reintentar
const sesion = montarLayout();

const $ = (id) => document.getElementById(id);
const principal = $('principal');
const panelEl = $('panel');
const SIN_CAMBIOS = 'Hay cambios sin guardar. ¿Salir sin guardar?';
const BTN = 'btn w-full';
// ponytail: la lista no se pagina; un mes (~1,500 documentos) es el tope. Más, con paginación en la API.
const MAXIMO_DIAS = 31;
const MONO = 'font-mono text-sm break-all';

const estado = {
  rango: { desde: '', hasta: '' }, buscar: '', filtro: '', tipo: '', datos: null, idDte: null, detalle: null, vista: '', f: {},
  sucio: false, enviando: false, peticion: 0, peticionClientes: 0, resultados: [], pidiendoCorreo: false,
};

const INSIGNIA = { PROCESADO: 'insignia-ok', RECHAZADO: 'insignia-error', CONTINGENCIA: 'insignia-aviso', INVALIDADO: 'insignia-apagada', PENDIENTE: 'insignia-apagada' };
const RECHAZADA = { '01': 'Factura rechazada', '03': 'Crédito fiscal rechazado', '05': 'Nota de crédito rechazada' };
const BLOQUEO_ANULAR = {
  TIENE_NC: 'Tiene una nota de crédito vigente: anúlela primero.',
  SIN_SELLO: 'Solo se anulan documentos con sello de Hacienda.',
  NOTA_CREDITO: 'Las notas de crédito no se anulan desde aquí.',
};
const BLOQUEO_NC = { FUERA_DE_PLAZO: 'Venció el plazo para emitir notas de crédito.', TODO_ACREDITADO: 'Ya se acreditó todo este crédito fiscal.' };

const diaTexto = (f) => `${DIAS[diaSemana(f) - 1]} ${fechaLarga(f)}`;
/** Plazo dentro de una frase: «hasta hoy, 7:04 p. m.» o «hasta 9 dic, 12:53 p. m.». */
const plazo = (v) => fechaHora(v).replace(/^Hoy/, 'hoy');
const buscando = () => estado.buscar.trim().length >= 3;
const MAXIMO_BUSQUEDA = 50; // la API corta la búsqueda en 50, sin páginas
const variosDias = () => !buscando() && estado.rango.desde !== estado.rango.hasta;
const nombreReceptor = (d) => (d.receptorNombre ? escapar(d.receptorNombre) : '<span class="text-texto-secundario">Consumidor final</span>');
const mono = (t) => `<span class="${MONO}">${escapar(t)}</span>`;
const enmascarar = (correo) => String(correo ?? '').replace(/^(.)[^@]*@/, '$1•••@');
const sinPunto = (t) => String(t ?? '').trim().replace(/\.$/, '');

const panel = crearPanel({
  panel: panelEl,
  fondo: $('fondo-panel'),
  vacio: `${icono('facturacion', 'mx-auto mb-3 size-8 text-texto-deshabilitado')}<p>Toque un documento para ver su detalle.</p>`,
  alCerrar: () => {
    if (estado.sucio && !confirm(SIN_CAMBIOS)) return false;
    Object.assign(estado, { sucio: false, idDte: null, detalle: null, vista: '', pidiendoCorreo: false });
    marcarSeleccion();
    sincronizarUrl();
    return true;
  },
});

function sincronizarUrl() {
  const url = new URL(location.href);
  const { desde, hasta } = estado.rango;
  for (const k of ['fecha', 'desde', 'hasta']) url.searchParams.delete(k);
  if (desde === hasta) url.searchParams.set('fecha', desde);
  else { url.searchParams.set('desde', desde); url.searchParams.set('hasta', hasta); }
  for (const [k, v] of [['buscar', buscando() ? estado.buscar.trim() : ''], ['id', estado.idDte ?? '']]) {
    if (v) url.searchParams.set(k, v); else url.searchParams.delete(k);
  }
  history.replaceState(null, '', url);
}

// --- Lista -----------------------------------------------------------------------

function marcarSeleccion() {
  for (const b of document.querySelectorAll('[data-accion="doc"]')) {
    if (Number(b.dataset.id) === estado.idDte) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
  }
}

function htmlFila(d) {
  const anulado = d.estado === 'INVALIDADO';
  return `<li><button type="button" data-accion="doc" data-id="${d.idDte}"
    class="grid min-h-[56px] w-full cursor-pointer grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-3 border-b border-neutro-100 px-4 py-2 text-left text-15 leading-tight tabular-nums hover:bg-fondo-sutil aria-[current=true]:bg-fondo-sutil aria-[current=true]:shadow-[inset_3px_0_0_var(--color-neutro-900)]">
    <span class="whitespace-nowrap text-sm text-texto-secundario">${buscando() || variosDias() ? `${fechaCorta(d.fecEmi)}<br>` : ''}${hora12(d.horEmi)}</span>
    <span class="min-w-0"><b class="block truncate font-semibold">${nombreReceptor(d)}</b>
      <small class="block truncate text-13 text-texto-secundario">${NOMBRE_DTE[d.tipoDte]} · <span class="font-mono">${escapar(numeroCorto(d.numeroControl))}</span></small></span>
    <span class="flex flex-col items-end gap-1"><b class="font-semibold ${anulado ? 'text-texto-secundario line-through' : ''}">${dinero(d.totalPagar)}</b>
      <span class="insignia ${INSIGNIA[d.estado]}">${ESTADO_DTE[d.estado]}</span></span>
  </button></li>`;
}

const FILTROS = [['', 'Todas', 'todas'], ['PENDIENTE', 'Pendientes'], ['PROCESADO', 'Aceptadas'], ['RECHAZADO', 'Rechazadas'], ['CONTINGENCIA', 'En contingencia'], ['INVALIDADO', 'Anuladas']];

function pintar() {
  const { documentos, hacienda, contingencia, rechazados } = estado.datos;
  const cuenta = conteos(documentos);

  const { desde, hasta } = estado.rango;
  $('titulo-fecha').textContent = buscando() ? `Resultados de «${estado.buscar.trim()}»` : variosDias() ? textoRango(estado.rango) : diaTexto(desde);
  $('desde').value = desde;
  $('hasta').value = hasta;
  document.querySelector('[data-accion="hoy"]').setAttribute('aria-pressed', String(!buscando() && esHoy(estado.rango)));
  document.querySelector('[data-accion="dia-anterior"]').setAttribute('aria-label', variosDias() ? 'Días anteriores' : 'Día anterior');
  document.querySelector('[data-accion="dia-siguiente"]').setAttribute('aria-label', variosDias() ? 'Días siguientes' : 'Día siguiente');
  const total = documentos.filter((d) => d.estado !== 'INVALIDADO').reduce((s, d) => s + Number(d.totalPagar), 0);
  $('resumen').textContent = documentos.length
    ? buscando() && documentos.length >= MAXIMO_BUSQUEDA
      ? `Los ${MAXIMO_BUSQUEDA} más recientes: escriba más del nombre o el número para afinar.`
      : `${documentos.length} ${documentos.length === 1 ? 'documento' : 'documentos'} · ${dinero(total)}`
    : 'No hay documentos.';
  $('hacienda').innerHTML = hacienda.enLinea
    ? '<span class="insignia insignia-ok">Hacienda en línea</span>'
    : '<span class="insignia insignia-aviso">Hacienda sin respuesta</span>';

  const rechazo = (r) => `<p class="min-w-0 flex-1"><b class="font-semibold">${RECHAZADA[r.tipoDte]} por Hacienda:</b> <span class="font-mono text-sm">${escapar(numeroCorto(r.numeroControl))}</span>, ${r.receptorNombre ? escapar(r.receptorNombre) : 'consumidor final'}, ${dinero(r.totalPagar)}.
      ${escapar(sinPunto(r.descripcionMsg))}${r.observaciones?.length ? ` (${escapar(r.observaciones.map(sinPunto).join('; '))})` : ''}. ${rechazoVencido(r)
    ? `Venció el plazo para ${r.tipoDte === '03' ? 'corregirlo' : 'corregirla'} (era hasta ${escapar(plazo(r.corregirHasta))}). ${seEmiteDeNuevo(r.tipoDte) ? `Hay que emitir ${r.tipoDte === '03' ? 'uno nuevo' : 'una nueva'}.` : NC_VENCIDA}`
    : `Tiene hasta ${escapar(plazo(r.corregirHasta))} para ${r.tipoDte === '03' ? 'corregirlo' : 'corregirla'}.`}</p>
    ${puedeOperar && (!rechazoVencido(r) || seEmiteDeNuevo(r.tipoDte)) ? `<button type="button" class="btn btn-secundario h-9 px-3 text-sm" data-accion="corregir" data-id="${r.idDte}">${rechazoVencido(r) ? 'Emitir nuevo' : 'Corregir y reenviar'}</button>` : ''}`;
  // Los que aún se corrigen corren contra el reloj y van a la vista; los vencidos se juntan en uno plegado para no apilarse.
  const vencidos = rechazados.filter((r) => rechazoVencido(r));
  const franjas = rechazados.filter((r) => !rechazoVencido(r)).map((r) => `<div class="aviso aviso-error flex-wrap items-center">${icono('alerta')}${rechazo(r)}</div>`);
  if (vencidos.length) {
    franjas.push(`<details class="group aviso aviso-error block">
      <summary class="flex cursor-pointer list-none items-center gap-3 [&::-webkit-details-marker]:hidden">${icono('alerta')}
        <span class="flex-1"><b class="font-semibold">${vencidos.length === 1 ? '1 documento rechazado' : `${vencidos.length} documentos rechazados`} con el plazo vencido.</b> Ya no se corrigen: se emiten de nuevo.</span>
        <span class="font-semibold underline group-open:hidden">Ver ${vencidos.length === 1 ? 'cuál' : 'cuáles'}</span><span class="hidden font-semibold underline group-open:inline">Ocultar</span>
      </summary>
      <ul class="mt-3 flex max-h-72 flex-col overflow-y-auto border-t border-current/20 pl-[30px]">${vencidos.map((r) => `<li class="flex flex-wrap items-center gap-3 border-b border-current/20 py-3 last:border-0">${rechazo(r)}</li>`).join('')}</ul>
    </details>`);
  }
  if (contingencia) {
    const h = new Date(contingencia.inicio);
    franjas.push(`<div class="aviso aviso-aviso flex-wrap items-center">${icono('advertencia')}
      <p class="min-w-0 flex-1">Desde ${h.getHours() % 12 === 1 ? 'la' : 'las'} ${hora12(`${h.getHours()}:${h.getMinutes()}`)} Hacienda no responde. Puede seguir cobrando: los documentos se transmiten cuando vuelva la conexión.</p>
      <button type="button" class="btn btn-secundario h-9 px-3 text-sm" data-accion="contingencia">Ver detalle</button></div>`);
  }
  $('avisos').innerHTML = franjas.join('');

  $('filtros').innerHTML = `${FILTROS.map(([valor, texto, clave]) => `<label class="chip"><input type="radio" name="estado" value="${valor}" ${estado.filtro === valor ? 'checked' : ''}>${texto} (${cuenta[clave ?? valor]})</label>`).join('')}
    <label class="campo-caja ml-auto h-9 min-h-0 w-44"><span class="sr-only">Tipo de documento</span><select id="tipo">
      <option value="">Todos los tipos</option>${Object.entries(NOMBRE_DTE).map(([k, v]) => `<option value="${k}" ${estado.tipo === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>`;

  const visibles = filtrar(documentos, { estado: estado.filtro, tipo: estado.tipo, texto: '' });
  $('lista').innerHTML = visibles.length
    ? `<ul class="tarjeta overflow-hidden rounded-grande px-4">${visibles.map(htmlFila).join('')}</ul>`
    : `<p class="tarjeta rounded-grande px-4 py-10 text-center text-texto-secundario">${buscando() ? 'No hay documentos con ese texto.' : variosDias() ? 'No hay documentos en estas fechas.' : 'No hay documentos este día.'}</p>`;
  marcarSeleccion();
}

async function cargar() {
  const id = ++estado.peticion;
  sincronizarUrl();
  try {
    const datos = await listarDtes(buscando() ? { buscar: estado.buscar.trim() } : estado.rango);
    if (id !== estado.peticion) return false;
    estado.datos = { ...datos, documentos: datos.documentos ?? [], rechazados: datos.rechazados ?? [], hacienda: datos.hacienda ?? { enLinea: true } };
    pintar();
    return true;
  } catch (error) {
    if (id === estado.peticion) $('lista').innerHTML = aviso('aviso-error', 'alerta', error.message);
    return false;
  }
}

/** Va a otro día o rango; `cambio` = el campo que tocó la persona ('desde' | 'hasta'), para corregir el otro. */
function irA(rango, cambio = 'desde') {
  const devolver = () => { $('desde').value = estado.rango.desde; $('hasta').value = estado.rango.hasta; };
  if (!FECHA.test(rango.desde) || !FECHA.test(rango.hasta)) return devolver();
  const nuevo = ajustarRango(rango, cambio, { maximo: MAXIMO_DIAS });
  if (nuevo.desde === estado.rango.desde && nuevo.hasta === estado.rango.hasta && !buscando()) return devolver();
  if (estado.sucio && !confirm(SIN_CAMBIOS)) return devolver();
  estado.sucio = false;
  estado.rango = nuevo;
  estado.buscar = '';
  $('buscar').value = '';
  panel.cerrar();
  cargar();
}

// --- Formularios: utilidades -----------------------------------------------------

const guardarForm = (form) => {
  for (const el of form.elements) if (el.name && el.name !== 'cliente' && el.type !== 'button' && (el.type !== 'radio' || el.checked)) estado.f[el.name] = el.value;
};

function errorGeneral(texto, observaciones = []) {
  const caja = $('error-general');
  caja.innerHTML = `${icono('alerta')}<div><p>${escapar(texto)}</p>${observaciones.length ? `<ul class="mt-1 list-disc pl-5">${observaciones.map((o) => `<li>${escapar(o)}</li>`).join('')}</ul>` : ''}</div>`;
  caja.classList.remove('hidden');
  caja.scrollIntoView({ block: 'nearest' }); // el botón está al pie: sin esto el aviso queda fuera de la vista
}

/** Pinta los errores por campo; los que no tienen dónde (clave sin campo) van arriba, en texto. */
function mostrarCampos(form, campos) {
  $('error-general').classList.add('hidden');
  mostrarErrores(form, campos);
  const sueltos = Object.entries(campos).filter(([k]) => !form.querySelector(`#error-${k}`) || !form.elements[k]).map(([, v]) => v);
  if (sueltos.length) errorGeneral(sueltos.join(' '));
}

/** Errores de la API (400 con `campos`; 409 y 503 con `mensaje` y a veces `observaciones`). */
function errorApi(form, error) {
  if (error.detalle?.campos) mostrarCampos(form, error.detalle.campos);
  else errorGeneral(error.message, error.detalle?.observaciones ?? []);
}

const pieForm = (texto, boton) => `<div class="mt-auto flex flex-col gap-3 border-t border-borde-default p-6">
  ${texto ? `<p class="text-13 text-texto-secundario">${texto}</p>` : ''}
  <div class="grid grid-cols-2 gap-3"><button type="button" class="btn btn-secundario" data-accion="volver">Cancelar</button>${boton}</div></div>`;

const selectTipoDoc = (valor, nombre) => `<select id="f-${nombre}" name="${nombre}"><option value="">Elija…</option>${Object.entries(TIPO_DOCUMENTO).map(([k, v]) => `<option value="${k}" ${k === valor ? 'selected' : ''}>${v}</option>`).join('')}</select>`;

/** Nombre, tipo y número de documento de quien aparece en el documento (precarga de anular y corregir). */
function personaDe(d) {
  const r = d.json?.receptor ?? {};
  return {
    nombre: d.receptorNombre ?? r.nombre ?? '',
    ...documentoParaFormulario(r.tipoDocumento ?? (r.nit ? '36' : ''), r.numDocumento ?? r.nit ?? ''),
    correo: r.correo ?? d.receptorCorreo ?? '',
  };
}

// --- Detalle ---------------------------------------------------------------------

async function abrir(id, { vista = 'detalle', exito = '', error = '', origen } = {}) {
  if (estado.sucio && !confirm(SIN_CAMBIOS)) return;
  estado.sucio = false;
  estado.idDte = Number(id);
  panel.abrir(origen);
  marcarSeleccion();
  try {
    estado.detalle = await obtenerDte(id);
  } catch (e) {
    panelEl.innerHTML = `${htmlCabecera('Documento', '')}${htmlError(e.message)}`;
    return;
  }
  sincronizarUrl();
  mostrarVista(vista, { exito, error });
}

function mostrarVista(vista, extra = {}) {
  const d = estado.detalle;
  estado.vista = vista;
  estado.sucio = false;
  estado.pidiendoCorreo = false;
  if (vista === 'anular') { const p = personaDe(d); estado.f = { tipoAnulacion: '', motivo: '', 'solicitante-nombre': p.nombre, 'solicitante-tipo': p.tipo, 'solicitante-numero': p.numero, cliente: null, consumidorFinal: false }; }
  if (vista === 'nc') estado.f = { motivo: '', reembolso: String(d.pagos[0]?.idFormaPago ?? ''), 'reembolso-referencia': '' };
  if (vista === 'corregir') { const p = personaDe(d); estado.f = { 'receptor-nombre': p.nombre, 'receptor-tipo': p.tipo, 'receptor-numero': p.numero, 'receptor-correo': p.correo }; }
  panelEl.setAttribute('aria-label', { detalle: 'Detalle del documento', anular: 'Anular documento', nc: 'Nota de crédito', corregir: 'Corregir documento rechazado', contingencia: 'Contingencia' }[vista]);
  ({ detalle: pintarDetalle, anular: pintarAnular, nc: pintarNc, corregir: pintarCorregir })[vista](extra);
  panel.enfocarTitulo(true);
}

const cabeceraDoc = (d, titulo = null) => htmlCabecera(titulo ?? d.receptorNombre ?? 'Consumidor final',
  `${NOMBRE_DTE[d.tipoDte]} · ${fechaLarga(d.fecEmi)} · ${hora12(d.horEmi)}`,
  { antes: `<span class="insignia ${INSIGNIA[d.estado]} mb-1.5">${ESTADO_DTE[d.estado]}</span>` });

const enlaceDoc = (r, texto) => `<button type="button" class="cursor-pointer text-left font-semibold underline underline-offset-2" data-accion="abrir" data-id="${r.idDte}">${texto ?? escapar(numeroCorto(r.numeroControl))}</button>`;

// Números de 31 a 40 caracteres: van a todo el ancho del panel (en la columna de 1fr se partían a la mitad)
const copiable = (etiqueta, valor) => `<dt class="col-span-2 flex items-baseline justify-between gap-2">${etiqueta}
  <button type="button" class="cursor-pointer text-13 font-semibold text-texto-principal underline underline-offset-2" data-accion="copiar" data-valor="${escapar(valor)}" aria-label="Copiar ${etiqueta.toLowerCase()}">Copiar</button></dt>
  <dd class="col-span-2 -mt-2 text-13 break-all">${mono(valor)}</dd>`;

function htmlRelaciones(d) {
  const filas = [];
  if (d.relacionado) filas.push(`<dt>Relación</dt><dd>Corrige el crédito fiscal ${enlaceDoc(d.relacionado)}</dd>`);
  if (d.notasCredito?.length) filas.push(`<dt>Notas de crédito</dt><dd>${d.notasCredito.map((n) => `${enlaceDoc(n)} <small>${ESTADO_DTE[n.estado]} · ${dinero(n.totalPagar)}</small>`).join('')}</dd>`);
  if (d.reemplazaA) filas.push(`<dt>Reemplaza a</dt><dd>${enlaceDoc(d.reemplazaA)}</dd>`);
  if (d.emitidoDeNuevo) filas.push(`<dt>Emitido de nuevo</dt><dd>${enlaceDoc(d.emitidoDeNuevo)}<small>Este no tiene validez: el que vale es el nuevo.</small></dd>`);
  if (d.invalidacion) {
    const i = d.invalidacion;
    filas.push(`<dt>Anulado</dt><dd>${escapar(TIPO_ANULACION[i.tipoAnulacion])}<small>${escapar(i.motivo)}</small><small>La pidió ${escapar(i.solicitante)} · ${escapar(fechaHora(i.fecha))}</small>
      ${i.reemplazo ? `<small>Lo reemplaza ${enlaceDoc(i.reemplazo)}</small>` : ''}</dd>`);
  }
  return filas.length ? `<div class="separa"></div><dl class="datos">${filas.join('')}</dl>` : '';
}

function htmlAnulacion(d) {
  if (!puedeAnular || d.estado === 'INVALIDADO') return '';
  const { hasta, bloqueo } = d.anulacion;
  const texto = !bloqueo ? `Se puede anular hasta el ${fechaLarga(hasta)}`
    : bloqueo === 'FUERA_DE_PLAZO' ? `Venció el plazo el ${fechaLarga(hasta)}` : BLOQUEO_ANULAR[bloqueo] ?? '';
  const boton = !bloqueo ? `<button type="button" class="cursor-pointer text-left font-semibold text-estado-error underline underline-offset-2" data-accion="anular">Anular ${d.tipoDte === '01' ? 'factura' : 'crédito fiscal'}</button>` : '';
  return `<p class="px-6 text-sm text-texto-secundario">${boton}${boton ? '<br>' : ''}${escapar(texto)}</p>`;
}

function htmlCorreoEnviado(d) {
  if (d.estado !== 'PROCESADO' && d.estado !== 'CONTINGENCIA') return '';
  return `<dt>Correo</dt><dd>${d.correoEnviadoEn ? `PDF y JSON enviados a ${escapar(enmascarar(d.receptorCorreo))}<small>${escapar(fechaHora(d.correoEnviadoEn))}</small>` : 'No se ha enviado'}</dd>`;
}

function pintarDetalle({ exito = '', error = '' } = {}) {
  const d = estado.detalle;
  const imprimible = d.estado === 'PROCESADO' || d.estado === 'CONTINGENCIA';
  const nc = d.notaCredito;
  const subtotal = d.tipoDte === '01' ? d.totalGravada - d.totalIva : d.totalGravada;
  const acciones = [
    imprimible ? `<a class="${BTN} btn-secundario" href="dte-imprimir.html?id=${d.idDte}">${icono('imprimir')}Imprimir</a>` : '',
    `<button type="button" class="${BTN} btn-secundario" data-accion="json">${icono('descargar')}Descargar JSON</button>`,
    puedeOperar && imprimible ? `<button type="button" class="${BTN} btn-secundario" data-accion="correo">Reenviar correo</button>` : '',
    d.estado === 'PROCESADO' || d.estado === 'INVALIDADO' ? `<a class="${BTN} btn-secundario" href="${escapar(urlConsulta(d))}" target="_blank" rel="noopener">Ver en Hacienda</a>` : '',
    puedeOperar && d.estado === 'RECHAZADO' && !d.emitidoDeNuevo && (!rechazoVencido(d.rechazo) || seEmiteDeNuevo(d.tipoDte)) ? `<button type="button" class="${BTN} btn-primario" data-accion="vista" data-vista="corregir">${rechazoVencido(d.rechazo) ? 'Emitir nuevo' : 'Corregir y reenviar'}</button>` : '',
    puedeNotaCredito && d.tipoDte === '03' && nc && !nc.bloqueo ? `<button type="button" class="${BTN} btn-secundario" data-accion="vista" data-vista="nc">Emitir nota de crédito</button>` : '',
  ].join('');
  const sinNc = puedeNotaCredito && d.tipoDte === '03' && d.estado === 'PROCESADO' && nc?.bloqueo in BLOQUEO_NC ? `<p class="px-6 text-sm text-texto-secundario">${BLOQUEO_NC[nc.bloqueo]}</p>` : '';

  panelEl.innerHTML = `
    ${cabeceraDoc(d)}
    ${exito ? htmlExito(exito) : ''}${error ? `${htmlError(error)}<div class="h-4"></div>` : ''}
    ${d.rechazo ? `<div class="aviso aviso-error mx-6 mb-4">${icono('alerta')}<div><b class="block font-semibold">Hacienda lo rechazó</b>${escapar(d.rechazo.descripcionMsg)}
      ${d.rechazo.observaciones.length ? `<ul class="mt-1 list-disc pl-5">${d.rechazo.observaciones.map((o) => `<li>${escapar(o)}</li>`).join('')}</ul>` : ''}
      <span class="mt-1 block text-sm">${d.emitidoDeNuevo ? 'Ya se emitió uno nuevo para esta venta.' : rechazoVencido(d.rechazo)
    ? `Venció el plazo para corregirlo (era hasta ${escapar(plazo(d.rechazo.corregirHasta))}). ${seEmiteDeNuevo(d.tipoDte) ? 'Ya no se reenvía: se emite uno nuevo.' : NC_VENCIDA}` : `Tiene hasta ${escapar(plazo(d.rechazo.corregirHasta))} para corregirlo.`}</span></div></div>` : ''}
    <dl class="datos">
      ${copiable('N.º de control', d.numeroControl)}
      ${copiable('Código', d.codigoGeneracion)}
      ${d.selloRecibido ? copiable('Sello', d.selloRecibido) : '<dt>Sello</dt><dd class="text-texto-secundario">Todavía no tiene</dd>'}
      ${d.cobradoPor ? `<dt>Cobró</dt><dd>${escapar(d.cobradoPor)}</dd>` : ''}
      ${d.pagos.length ? `<dt>Pago</dt><dd>${d.pagos.map((p) => `${escapar(p.nombre)} ${dinero(p.monto)}`).join('<br>')}</dd>` : ''}
      ${htmlCorreoEnviado(d)}
    </dl>
    ${d.lineas.length ? `<div class="separa"></div><h3 class="panel-titulo px-6">Detalle</h3>
    <ul class="flex flex-col gap-3 px-6 text-15">${d.lineas.map((l) => `<li class="flex justify-between gap-3"><span class="min-w-0"><b class="font-semibold">${escapar(l.descripcion)}</b>
      <span class="block text-sm text-texto-secundario tabular-nums">${l.cantidad} × ${dinero(l.precioUni)}${Number(l.montoDescu) ? ` <span class="font-semibold text-estado-exito">− ${dinero(l.montoDescu)} de descuento</span>` : ''}${l.empleado ? ` · ${l.tipo === 'SERVICIO' ? 'Realizó' : 'Vendió'} ${escapar(l.empleado)}` : ''}</span></span>
      <span class="tabular-nums">${dinero(l.venta)}</span></li>`).join('')}</ul>` : ''}
    <dl class="mx-6 mt-4 grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-t border-borde-default pt-3 text-15 tabular-nums">
      <dt class="text-texto-secundario">Subtotal sin IVA</dt><dd class="text-right">${dinero(subtotal)}</dd>
      <dt class="text-texto-secundario">IVA 13 %</dt><dd class="text-right">${dinero(d.totalIva)}</dd>
      ${Number(d.ivaRetenido) ? `<dt class="text-texto-secundario">IVA retenido</dt><dd class="text-right">${dinero(d.ivaRetenido)}</dd>` : ''}
      <dt class="font-semibold">Total</dt><dd class="text-right font-semibold ${d.estado === 'INVALIDADO' ? 'line-through' : ''}">${dinero(d.totalPagar)}</dd></dl>
    ${htmlRelaciones(d)}
    ${estado.pidiendoCorreo ? htmlFormCorreo(d) : ''}
    <div class="mt-auto flex flex-col gap-2 p-6">${acciones}</div>
    ${sinNc}${htmlAnulacion(d)}<div class="h-6"></div>`;
}

function htmlFormCorreo(d) {
  return `<form id="form-correo" class="mx-6 mt-4 flex flex-col gap-3 rounded-medio border border-borde-default p-4" novalidate>
    <div id="error-general" class="aviso aviso-error hidden" role="alert"></div>
    ${campo({ nombre: 'correo', columna: 'correo', etiqueta: 'Correo de la clienta', obligatorio: true, control: entrada('correo', d.receptorCorreo ?? '', 'type="email" autocomplete="off"') })}
    <div class="grid grid-cols-2 gap-3"><button type="button" class="btn btn-secundario" data-accion="correo-cancelar">Cancelar</button><button type="submit" class="btn btn-primario">Enviar</button></div></form>`;
}

async function enviarCorreo(correo) {
  const d = estado.detalle;
  try {
    const r = await enviarCorreoDte(d.idDte, correo);
    await abrir(d.idDte, { exito: `Se envió el PDF y el JSON a ${enmascarar(r.correo)}.` });
  } catch (error) {
    if (estado.pidiendoCorreo && $('form-correo')) errorApi($('form-correo'), error);
    else pintarDetalle({ error: error.message });
  }
}

// --- Anular ----------------------------------------------------------------------

function htmlCliente(d, f) {
  const elegido = f.cliente || f.consumidorFinal;
  if (elegido) {
    const nombre = f.cliente ? [f.cliente.nombre, f.cliente.apellido].filter(Boolean).join(' ') : 'Consumidor final sin datos';
    return `<div data-campo="cliente"><span class="campo-etiqueta">Clienta correcta</span>
      <div class="flex items-center gap-3 rounded-medio border border-borde-default px-3 py-2"><b class="min-w-0 flex-1 truncate text-15 font-semibold">${escapar(nombre)}</b>
        <button type="button" name="cliente" class="cursor-pointer text-sm font-semibold underline underline-offset-2" data-accion="cliente-quitar">Cambiar</button></div>
      <p class="campo-error hidden" id="error-cliente"></p></div>`;
  }
  return `${campo({ nombre: 'cliente', columna: 'cliente', etiqueta: 'Clienta correcta', obligatorio: true, ayuda: d.tipoDte === '03' ? 'Solo clientas con NRC.' : '',
    control: `${icono('buscar')}${entrada('cliente', '', 'type="search" autocomplete="off" placeholder="Nombre o teléfono"')}` })}
    <ul id="resultados-cliente" class="-mt-3 flex flex-col"></ul>
    ${d.tipoDte === '01' ? '<button type="button" class="btn btn-secundario w-full" data-accion="consumidor-final">Consumidor final sin datos</button>' : ''}`;
}

function htmlReembolsos(d, f) {
  return `<div class="flex flex-col gap-3"><p class="text-sm font-semibold">Se devuelve lo que pagó</p>
    ${d.pagos.map((p, i) => `<div class="rounded-medio border border-borde-default p-3"><div class="flex justify-between text-15"><span>${escapar(p.nombre)}</span><b class="tabular-nums">${dinero(p.monto)}</b></div>
      ${p.pideReferencia ? campo({ nombre: `reembolso-${i}`, columna: `reembolso-${i}`, etiqueta: 'Referencia', obligatorio: true, control: entrada(`reembolso-${i}`, f[`reembolso-${i}`], 'maxlength="40" autocomplete="off"') }) : ''}</div>`).join('')}
    <p class="text-13 text-texto-secundario">Necesita la caja abierta.</p></div>`;
}

function pintarAnular() {
  const d = estado.detalle;
  const f = estado.f;
  const tipo = Number(f.tipoAnulacion);
  const nombreDoc = d.tipoDte === '01' ? 'factura' : 'crédito fiscal';
  const radio = (valor, texto) => `<label class="flex cursor-pointer items-center gap-2 text-15"><input type="radio" name="tipoAnulacion" ${valor === 1 ? 'id="f-tipoAnulacion"' : ''} value="${valor}" ${tipo === valor ? 'checked' : ''}>${texto}</label>`;
  panelEl.innerHTML = `<form id="form-anular" data-ayuda="anular-un-documento" class="flex min-h-0 flex-1 flex-col" novalidate>
    ${htmlCabecera(`Anular ${nombreDoc}`, `${escapar(d.receptorNombre ?? 'Consumidor final')} · <span class="font-mono">${escapar(numeroCorto(d.numeroControl))}</span> · ${dinero(d.totalPagar)}`)}
    <div id="error-general" class="aviso aviso-error mx-6 mb-4 hidden" role="alert"></div>
    <div class="aviso aviso-aviso mx-6 mb-4">${icono('advertencia')}<div><b class="block font-semibold">No se puede deshacer</b>${tipo === 2
    ? 'La venta queda anulada, el inventario regresa y la comisión se descuenta.' : tipo === 1 ? 'La venta sigue; solo cambia el documento.' : 'Elija el motivo para ver qué pasa.'}</div></div>
    <div class="flex flex-col gap-4 px-6 pb-4">
      <fieldset data-campo="tipoAnulacion"><legend class="campo-etiqueta">Motivo <span class="text-estado-error" aria-hidden="true">*</span></legend>
        <div class="flex flex-col gap-2">${radio(1, 'Error en los datos de la clienta')}${radio(2, 'Se deshizo la venta')}</div>
        <p class="campo-error hidden" id="error-tipoAnulacion"></p></fieldset>
      ${tipo === 1 ? htmlCliente(d, f) : ''}${tipo === 2 ? htmlReembolsos(d, f) : ''}
      ${campo({ nombre: 'motivo', columna: 'motivo', etiqueta: 'Detalle', obligatorio: true, ayuda: `Este texto lo recibe Hacienda. <span id="contador" class="tabular-nums">${f.motivo.length}/200</span>`,
        control: `<textarea id="f-motivo" name="motivo" maxlength="200" rows="3">${escapar(f.motivo)}</textarea>` })}
      <fieldset class="flex flex-col gap-3"><legend class="campo-etiqueta">Quién la pide</legend>
        ${campo({ nombre: 'solicitante-nombre', columna: 'solicitante-nombre', etiqueta: 'Nombre', obligatorio: true, control: entrada('solicitante-nombre', f['solicitante-nombre'], 'maxlength="100" autocomplete="off"') })}
        <div class="grid grid-cols-2 gap-3">
          ${campo({ nombre: 'solicitante-tipo', columna: 'solicitante-tipo', etiqueta: 'Documento', obligatorio: true, control: selectTipoDoc(f['solicitante-tipo'], 'solicitante-tipo') })}
          ${campo({ nombre: 'solicitante-numero', columna: 'solicitante-numero', etiqueta: 'Número', obligatorio: true, control: entrada('solicitante-numero', f['solicitante-numero'], 'maxlength="20" autocomplete="off"') })}
        </div></fieldset>
    </div>
    ${d.responsable ? pieForm(`Responsable: ${escapar(d.responsable.nombre)} · Plazo: ${escapar(fechaLarga(d.anulacion.hasta))}`,
    `<button type="submit" class="btn btn-peligro" ${estado.enviando ? 'disabled' : ''}>Anular ${nombreDoc}</button>`)
    : `<div class="mt-auto p-6"><div class="aviso aviso-aviso">${icono('advertencia')}<p>Su usuario no tiene un empleado vinculado, así que no puede anular documentos.</p></div></div>`}
  </form>`;
}

let esperaCliente;
function buscarClientes(texto) {
  clearTimeout(esperaCliente);
  const id = ++estado.peticionClientes;
  const lista = $('resultados-cliente');
  if (!lista) return;
  if (texto.trim().length < 2) { lista.innerHTML = ''; return; }
  esperaCliente = setTimeout(async () => {
    try {
      const { contenido } = await listarClientes({ buscar: texto });
      if (id !== estado.peticionClientes || !$('resultados-cliente')) return;
      estado.resultados = contenido.filter((c) => estado.detalle.tipoDte !== '03' || !('nrc' in c) || c.nrc).slice(0, 5);
      $('resultados-cliente').innerHTML = estado.resultados.length
        ? estado.resultados.map((c) => `<li><button type="button" class="flex w-full cursor-pointer items-baseline justify-between gap-3 rounded-chico px-3 py-2 text-left text-15 hover:bg-fondo-sutil" data-accion="cliente-elegir" data-id="${c.idCliente}"><b class="truncate font-semibold">${escapar([c.nombre, c.apellido].filter(Boolean).join(' '))}</b><span class="text-sm text-texto-secundario">${escapar(c.telefono ?? '')}</span></button></li>`).join('')
        : '<li class="px-3 py-2 text-sm text-texto-secundario">No hay clientas con ese nombre o teléfono.</li>';
    } catch {
      if (id === estado.peticionClientes && $('resultados-cliente')) $('resultados-cliente').innerHTML = '<li class="px-3 py-2 text-sm text-estado-error">No se pudo buscar. Inténtelo de nuevo.</li>';
    }
  }, 250);
}

async function elegirCliente(idCliente) {
  const ficha = await obtenerCliente(idCliente).catch(() => estado.resultados.find((x) => x.idCliente === idCliente)); // la ficha trae el NRC
  if (!ficha) return;
  estado.f.cliente = ficha;
  estado.sucio = true;
  pintarAnular();
  $('f-motivo').focus();
}

async function anular(form) {
  if (estado.enviando) return;
  guardarForm(form);
  const d = estado.detalle;
  const f = estado.f;
  const tipoAnulacion = Number(f.tipoAnulacion) || null;
  const reembolsos = tipoAnulacion === 2 ? d.pagos.map((p, i) => ({ idFormaPago: p.idFormaPago, monto: p.monto, referencia: (f[`reembolso-${i}`] ?? '').trim() })) : [];
  const solicitante = { nombre: f['solicitante-nombre'].trim(), tipoDocumento: f['solicitante-tipo'], numDocumento: f['solicitante-numero'].trim() };
  const { campos } = revisarAnulacion({
    tipoAnulacion, motivo: f.motivo.trim(), solicitante, idClienteReemplazo: f.cliente?.idCliente ?? null, clienteReemplazo: f.cliente,
    tipoDte: d.tipoDte, idClienteOriginal: d.idCliente, reembolsos, pagos: d.pagos,
  });
  if (tipoAnulacion === 1 && !f.cliente && !f.consumidorFinal) campos.cliente = 'Elija la clienta correcta.';
  mostrarCampos(form, campos);
  if (Object.keys(campos).length) return;

  estado.enviando = true;
  form.querySelector('[type="submit"]').disabled = true;
  try {
    const r = await invalidarDte(d.idDte, {
      tipoAnulacion, motivo: f.motivo.trim(), solicitante, idClienteReemplazo: tipoAnulacion === 1 ? f.cliente?.idCliente ?? null : null,
      reembolsos: reembolsos.map((x) => ({ ...x, referencia: x.referencia || null })),
    });
    estado.sucio = false;
    await cargar();
    await abrir(r.idDte, { exito: 'El documento se anuló.' });
  } catch (error) {
    errorApi(form, error);
    form.querySelector('[type="submit"]').disabled = false;
  } finally {
    estado.enviando = false;
  }
}

// --- Nota de crédito -------------------------------------------------------------

const seleccionNc = () => Object.fromEntries(estado.detalle.lineas.map((l, i) => [l.idDetalleVenta, Math.max(0, Number(estado.f[`linea-${i}`]) || 0)]));

function htmlTotalesNc() {
  const d = estado.detalle;
  const r = calcularNotaCredito(d.lineas, seleccionNc());
  return `<dt class="text-texto-secundario">Subtotal</dt><dd class="text-right">${dinero(r.subtotal)}</dd>
    <dt class="text-texto-secundario">IVA 13 %</dt><dd class="text-right">${dinero(r.iva)}</dd>
    <dt class="font-semibold">Total a acreditar</dt><dd class="text-right font-semibold">${dinero(r.total)}</dd>
    <dt class="col-span-2 pt-1 text-13 text-texto-secundario">El crédito fiscal queda en ${dinero(Math.max(0, Number(d.totalPagar) - r.total))}</dd>`;
}

function pintarNc() {
  const d = estado.detalle;
  const f = estado.f;
  const forma = d.pagos.find((p) => String(p.idFormaPago) === String(f.reembolso));
  const lineas = d.lineas.map((l, i) => {
    const max = l.cantidad - (l.acreditada ?? 0);
    return `<div data-campo="linea-${i}" class="rounded-medio border border-borde-default p-3">
      <b class="block text-15 font-semibold">${escapar(l.descripcion)}</b>
      <span class="block text-sm text-texto-secundario tabular-nums">${dinero(l.precioUni)} c/u${l.empleado ? ` · ${escapar(l.empleado)}` : ''}</span>
      <label class="mt-2 flex items-center gap-2 text-sm" for="f-linea-${i}">Cantidad
        <span class="campo-caja h-9 min-h-0 w-20"><input id="f-linea-${i}" name="linea-${i}" type="number" inputmode="numeric" min="0" max="${max}" step="1" value="${escapar(f[`linea-${i}`] ?? '')}" ${max <= 0 ? 'disabled' : ''}></span>
        de ${max}</label>
      <p class="campo-error hidden" id="error-linea-${i}"></p></div>`;
  }).join('');
  panelEl.innerHTML = `<form id="form-nc" data-ayuda="emitir-una-nota-de-credito" class="flex min-h-0 flex-1 flex-col" novalidate>
    ${htmlCabecera('Nota de crédito', `Sobre ${escapar(numeroCorto(d.numeroControl))} · ${escapar(d.receptorNombre ?? '')}`)}
    <div id="error-general" class="aviso aviso-error mx-6 mb-4 hidden" role="alert"></div>
    <div class="aviso aviso-info mx-6 mb-4">${icono('info')}<p>Resta del crédito fiscal; no lo anula.</p></div>
    <div class="flex flex-col gap-4 px-6 pb-4">
      <fieldset class="flex flex-col gap-3"><legend class="campo-etiqueta">Qué se acredita</legend>${lineas}<p class="campo-error hidden" id="error-lineas"></p></fieldset>
      ${campo({ nombre: 'motivo', columna: 'motivo', etiqueta: 'Motivo', obligatorio: true, ayuda: 'Va en las observaciones del documento.', control: `<textarea id="f-motivo" name="motivo" maxlength="3000" rows="3">${escapar(f.motivo)}</textarea>` })}
      ${campo({ nombre: 'reembolso', columna: 'reembolso', etiqueta: 'Forma de devolución', obligatorio: true,
        control: `<select id="f-reembolso" name="reembolso">${d.pagos.map((p) => `<option value="${p.idFormaPago}" ${String(p.idFormaPago) === String(f.reembolso) ? 'selected' : ''}>${escapar(p.nombre)}</option>`).join('')}</select>` })}
      ${forma?.pideReferencia ? campo({ nombre: 'reembolso-referencia', columna: 'reembolso-referencia', etiqueta: 'Referencia', obligatorio: true, control: entrada('reembolso-referencia', f['reembolso-referencia'], 'maxlength="40" autocomplete="off"') }) : ''}
      <dl id="totales-nc" class="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1 border-t border-borde-default pt-3 text-15 tabular-nums">${htmlTotalesNc()}</dl>
    </div>
    ${pieForm(`Se puede emitir hasta el ${escapar(fechaLarga(d.notaCredito.hasta))}. La nota se puede anular hasta el 10.º día hábil del mes siguiente; mientras esté vigente, el crédito fiscal no se puede anular.`,
    `<button type="submit" class="btn btn-primario" ${estado.enviando ? 'disabled' : ''}>Emitir nota de crédito</button>`)}
  </form>`;
}

async function emitirNc(form) {
  if (estado.enviando) return;
  guardarForm(form);
  const d = estado.detalle;
  const f = estado.f;
  const seleccion = seleccionNc();
  const reembolso = { idFormaPago: Number(f.reembolso) || null, referencia: (f['reembolso-referencia'] ?? '').trim() };
  const { campos } = revisarNotaCredito({ motivo: f.motivo.trim(), lineas: d.lineas, seleccion, reembolso, pagos: d.pagos });
  if (campos.reembolso && form.elements['reembolso-referencia']) { campos['reembolso-referencia'] = campos.reembolso; delete campos.reembolso; }
  mostrarCampos(form, campos);
  if (Object.keys(campos).length) return;

  estado.enviando = true;
  form.querySelector('[type="submit"]').disabled = true;
  try {
    const r = await emitirNotaCredito(d.idDte, {
      motivo: f.motivo.trim(),
      lineas: d.lineas.filter((l) => seleccion[l.idDetalleVenta] > 0).map((l) => ({ idDetalleVenta: l.idDetalleVenta, cantidad: seleccion[l.idDetalleVenta] })),
      reembolso: { idFormaPago: reembolso.idFormaPago, referencia: reembolso.referencia || null },
    });
    estado.sucio = false;
    await cargar();
    await abrir(r.idDte, { exito: 'La nota de crédito quedó emitida.' });
  } catch (error) {
    errorApi(form, error);
    form.querySelector('[type="submit"]').disabled = false;
  } finally {
    estado.enviando = false;
  }
}

// --- Corregir un rechazado -------------------------------------------------------

function pintarCorregir() {
  const d = estado.detalle;
  const f = estado.f;
  const r = d.rechazo;
  const nuevo = rechazoVencido(r);
  panelEl.innerHTML = `<form id="form-corregir" data-ayuda="corregir-un-documento-rechazado" class="flex min-h-0 flex-1 flex-col" novalidate>
    ${cabeceraDoc(d, nuevo ? 'Emitir documento nuevo' : 'Corregir y reenviar')}
    <div id="error-general" class="aviso aviso-error mx-6 mb-4 hidden" role="alert"></div>
    ${r ? `<div class="aviso aviso-error mx-6 mb-4">${icono('alerta')}<div><b class="block font-semibold">${escapar(r.descripcionMsg)}</b>
      ${r.observaciones.length ? `<ul class="list-disc pl-5">${r.observaciones.map((o) => `<li>${escapar(o)}</li>`).join('')}</ul>` : ''}
      <span class="mt-1 block text-sm">${nuevo ? `El plazo de 24 h venció: era hasta ${escapar(plazo(r.corregirHasta))}` : `Tiene hasta ${escapar(plazo(r.corregirHasta))} (24 h).`}</span></div></div>` : ''}
    ${nuevo ? '<p class="px-6 pb-4 text-15">Este documento nunca tuvo validez y ya no se puede reenviar. Se emite uno nuevo para la misma venta, con otro código de generación y otro número de control. La venta, la caja y el inventario no cambian.</p>' : ''}
    ${d.tipoDte === '01' ? htmlCamposReceptor(f) : htmlFichaReceptor(d, nuevo)}
    ${pieForm(nuevo ? 'Se emite con código y número nuevos.' : 'Se reenvía con el mismo código de generación.', `<button type="submit" class="btn btn-primario" ${estado.enviando ? 'disabled' : ''}>${nuevo ? 'Emitir nuevo' : 'Reenviar a Hacienda'}</button>`)}
  </form>`;
}

/**
 * Crédito fiscal y NC: el receptor sale de la ficha del cliente; se corrige allá y la API la vuelve a leer (receptor: null).
 * rel="opener": la sesión vive en sessionStorage y Chrome solo la copia a la pestaña nueva si conserva el opener
 * (target=_blank sin rel ya es noopener).
 */
function htmlFichaReceptor(d, nuevo = false) {
  return `<div class="flex flex-col gap-3 px-6 pb-4 text-15">
      <p>Los datos fiscales (NIT, NRC, actividad, dirección) salen de la ficha de <b class="font-semibold">${escapar(d.receptorNombre ?? 'la clienta')}</b>. ${rol === 'CONTADOR' ? 'Pida a recepción o a la administradora que los corrija' : 'Corríjalos allá'} y vuelva aquí para ${nuevo ? 'emitir el nuevo' : 'reenviar'}: la API lee la ficha otra vez.</p>
      ${d.idCliente ? `<a class="btn btn-secundario" href="clientes.html?id=${d.idCliente}" target="_blank" rel="opener">Abrir la ficha en Clientes</a>` : ''}
    </div>`;
}

function htmlCamposReceptor(f) {
  return `<div class="flex flex-col gap-4 px-6 pb-4">
      ${campo({ nombre: 'receptor-nombre', columna: 'receptor-nombre', etiqueta: 'Nombre', control: entrada('receptor-nombre', f['receptor-nombre'], 'maxlength="200" autocomplete="off"') })}
      <div class="grid grid-cols-2 gap-3">
        ${campo({ nombre: 'receptor-tipo', columna: 'receptor-tipo', etiqueta: 'Documento', control: selectTipoDoc(f['receptor-tipo'], 'receptor-tipo') })}
        ${campo({ nombre: 'receptor-numero', columna: 'receptor-numero', etiqueta: 'Número', control: entrada('receptor-numero', f['receptor-numero'], 'maxlength="20" autocomplete="off"') })}
      </div>
      ${campo({ nombre: 'receptor-correo', columna: 'receptor-correo', etiqueta: 'Correo', control: entrada('receptor-correo', f['receptor-correo'], 'type="email" autocomplete="off"') })}
    </div>`;
}

async function reenviar(form) {
  if (estado.enviando) return;
  guardarForm(form);
  const f = estado.f;
  const vacio = estado.detalle.tipoDte !== '01' // CCF y NC: la API vuelve a leer la ficha del cliente
    || ['receptor-nombre', 'receptor-tipo', 'receptor-numero', 'receptor-correo'].every((k) => !f[k].trim());
  const nuevo = rechazoVencido(estado.detalle.rechazo);
  estado.enviando = true;
  form.querySelector('[type="submit"]').disabled = true;
  try {
    const r = await (nuevo ? emitirNuevoDte : reenviarDte)(estado.detalle.idDte, vacio ? null : {
      nombre: f['receptor-nombre'].trim(), tipoDocumento: f['receptor-tipo'], numDocumento: f['receptor-numero'].trim(), correo: f['receptor-correo'].trim(),
    });
    estado.sucio = false;
    await cargar();
    await abrir(r.idDte, r.estado === 'RECHAZADO'
      ? { error: 'Hacienda lo rechazó otra vez. Revise las observaciones y corríjalo.' } : { exito: nuevo ? 'Hacienda aceptó el documento nuevo.' : 'Hacienda aceptó el documento.' });
  } catch (error) {
    errorApi(form, error);
    form.querySelector('[type="submit"]').disabled = false;
  } finally {
    estado.enviando = false;
  }
}

// --- Contingencia ----------------------------------------------------------------

function pintarContingencia({ exito = '', error = '' } = {}) {
  const { hacienda, contingencia: c } = estado.datos;
  estado.vista = 'contingencia';
  estado.idDte = null;
  marcarSeleccion();
  panel.abrir();
  panelEl.setAttribute('aria-label', 'Contingencia');
  const fh = (iso) => (iso ? escapar(fechaHora(iso)) : '—');
  const aviso24 = c?.eventoRecibido ? `Enviado ${fh(c.eventoRecibido)}` : c?.venceEvento ? `Hasta ${fh(c.venceEvento)}` : 'Plazo: 24 h después de que vuelva la conexión';
  const aviso72 = c?.venceLote ? `Hasta ${fh(c.venceLote)}` : 'Plazo: 72 h después del aviso';
  const paso = (n, titulo, texto) => `<li class="flex gap-3"><span class="grid size-6 shrink-0 place-items-center rounded-full bg-neutro-900 text-xs font-semibold text-texto-sobre-oscuro">${n}</span>
    <span class="text-15"><b class="block font-semibold">${titulo}</b><span class="text-sm text-texto-secundario">${texto}</span></span></li>`;
  panelEl.innerHTML = `
    ${htmlCabecera(c ? 'Hacienda no responde' : hacienda.enLinea ? 'Hacienda en línea' : 'Hacienda sin respuesta', c ?`Desde ${fh(c.inicio)} · ${escapar(TIPO_CONTINGENCIA[c.tipoContingencia])}` : `Último intento ${fh(hacienda.ultimoIntento)}`)}
    ${exito ? htmlExito(exito) : ''}${error ? `${htmlError(error)}<div class="h-4"></div>` : ''}
    ${c ? `<dl class="datos">
      ${c.motivo ? `<dt>Motivo</dt><dd>${escapar(c.motivo)}</dd>` : ''}
      <dt>Último intento</dt><dd>${fh(hacienda.ultimoIntento)}</dd>
      <dt>Próximo intento</dt><dd>${fh(hacienda.proximoIntento)}</dd>
      <dt>Sin transmitir</dt><dd class="tabular-nums">${c.documentos} ${c.documentos === 1 ? 'documento' : 'documentos'} · ${dinero(c.total)}</dd></dl>
    <div class="separa"></div>
    <ol class="flex flex-col gap-4 px-6">${paso(1, 'Seguir cobrando', 'Los documentos se guardan y se transmiten después.')}${paso(2, 'Avisar a Hacienda', aviso24)}${paso(3, 'Transmitir el lote', aviso72)}</ol>
    ${puedeOperar ? `<div class="mt-auto p-6"><button type="button" class="${BTN} btn-primario" data-accion="reintentar" ${estado.enviando ? 'disabled' : ''}>Reintentar ahora</button></div>` : ''}`
    : `<p class="px-6 text-15 text-texto-secundario">${hacienda.enLinea
      ? 'Todo se está transmitiendo con normalidad.'
      : 'Todavía no hay conexión con Hacienda: los documentos quedan pendientes y se transmiten cuando la haya.'}</p>`}`;
  panel.enfocarTitulo(true);
}

async function reintentar() {
  estado.enviando = true;
  try {
    await reintentarContingencia();
    estado.enviando = false;
    await cargar();
    pintarContingencia({ exito: 'Hacienda respondió y los documentos se transmitieron.' });
  } catch (error) {
    estado.enviando = false;
    pintarContingencia({ error: error.message });
  }
}

// --- Eventos ---------------------------------------------------------------------

const ACCIONES = {
  doc: (b) => abrir(b.dataset.id, { origen: b }),
  abrir: (b) => abrir(b.dataset.id),
  corregir: (b) => abrir(b.dataset.id, { vista: 'corregir', origen: b }),
  cerrar: () => panel.cerrar(),
  volver: () => { if (estado.sucio && !confirm(SIN_CAMBIOS)) return; mostrarVista('detalle'); },
  vista: (b) => mostrarVista(b.dataset.vista),
  anular: () => mostrarVista('anular'),
  contingencia: (b) => { if (estado.sucio && !confirm(SIN_CAMBIOS)) return; estado.sucio = false; panel.abrir(b); pintarContingencia(); },
  reintentar,
  json: () => descargar(`${estado.detalle.codigoGeneracion}.json`, JSON.stringify(estado.detalle.json, null, 2), 'application/json'),
  copiar: async (b) => {
    await navigator.clipboard?.writeText(b.dataset.valor).catch(() => {});
    b.textContent = 'Copiado';
    setTimeout(() => { b.textContent = 'Copiar'; }, 1500);
  },
  correo: () => {
    if (estado.detalle.receptorCorreo) enviarCorreo(null);
    else { estado.pidiendoCorreo = true; pintarDetalle(); $('f-correo').focus(); }
  },
  'correo-cancelar': () => { estado.pidiendoCorreo = false; pintarDetalle(); },
  'cliente-elegir': (b) => elegirCliente(Number(b.dataset.id)),
  'cliente-quitar': () => { estado.f.cliente = null; estado.f.consumidorFinal = false; pintarAnular(); $('f-cliente').focus(); },
  'consumidor-final': () => { estado.f.consumidorFinal = true; estado.sucio = true; pintarAnular(); $('f-motivo').focus(); },
  'dia-anterior': () => irA(moverRango(estado.rango, -1)),
  'dia-siguiente': () => irA(moverRango(estado.rango, 1)),
  hoy: () => irA({ desde: fechaIso(), hasta: fechaIso() }),
};

principal.addEventListener('click', (e) => {
  const boton = e.target.closest('[data-accion]');
  if (boton && !boton.disabled) ACCIONES[boton.dataset.accion]?.(boton);
});

panelEl.addEventListener('submit', (e) => {
  e.preventDefault();
  const { id } = e.target;
  if (id === 'form-anular') anular(e.target);
  else if (id === 'form-nc') emitirNc(e.target);
  else if (id === 'form-corregir') reenviar(e.target);
  else if (id === 'form-correo') {
    const correo = e.target.elements.correo.value.trim();
    if (!/^\S+@\S+\.\S+$/.test(correo)) mostrarCampos(e.target, { correo: 'Escriba un correo válido.' });
    else enviarCorreo(correo);
  }
});

panelEl.addEventListener('input', (e) => {
  const t = e.target;
  const form = t.form;
  if (!form || form.id === 'form-correo') return;
  estado.sucio = true;
  if (t.name === 'cliente') return buscarClientes(t.value);
  guardarForm(form);
  if (t.name === 'motivo' && $('contador')) $('contador').textContent = `${t.value.length}/200`;
  if (t.name.startsWith('linea-')) $('totales-nc').innerHTML = htmlTotalesNc();
});

panelEl.addEventListener('change', (e) => {
  const t = e.target;
  if (!t.form) return;
  guardarForm(t.form);
  if (t.name === 'tipoAnulacion') { estado.sucio = true; pintarAnular(); panelEl.querySelector('[name=tipoAnulacion]:checked').focus(); }
  else if (t.name === 'reembolso') { pintarNc(); $('f-reembolso').focus(); }
});

for (const k of ['desde', 'hasta']) $(k).addEventListener('change', (e) => irA({ ...estado.rango, [k]: e.target.value }, k));
let esperaBuscar;
$('buscar').addEventListener('input', (e) => {
  clearTimeout(esperaBuscar);
  esperaBuscar = setTimeout(() => {
    const antes = buscando();
    estado.buscar = e.target.value;
    if (buscando() || antes) cargar(); // con menos de 3 letras vuelve al día
  }, 300);
});
$('filtros').addEventListener('change', (e) => {
  if (e.target.name === 'estado') estado.filtro = e.target.value;
  else if (e.target.id === 'tipo') estado.tipo = e.target.value;
  else return;
  pintar();
});

// --- Arranque --------------------------------------------------------------------

for (const [accion, nombre] of [['dia-anterior', 'izquierda'], ['dia-siguiente', 'derecha']]) {
  document.querySelector(`[data-accion="${accion}"]`).innerHTML = icono(nombre);
}
$('icono-buscar').innerHTML = icono('buscar');

async function iniciar() {
  const params = new URLSearchParams(location.search);
  estado.rango = rangoDeUrl(params, { maximo: MAXIMO_DIAS });
  estado.buscar = params.get('buscar') ?? '';
  $('buscar').value = estado.buscar;
  $('lista').innerHTML = '<p class="py-8 text-center text-texto-secundario" role="status">Cargando los documentos…</p>';
  if (!(await cargar())) return;
  const id = Number(params.get('id'));
  if (id) abrir(id);
}

if (sesion) iniciar();
