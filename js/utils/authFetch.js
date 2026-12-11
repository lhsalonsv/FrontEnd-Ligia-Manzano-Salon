/**
 * authFetch.js — Ligia Manzano Salón
 * Envoltura de fetch para TODOS los servicios:
 *  - antepone API_BASE_URL a la ruta;
 *  - manda el token de Spring Security (Authorization: Bearer ...);
 *  - si el backend responde 401, cierra la sesión;
 *  - si responde 403 CAMBIO_CONTRASENA_REQUERIDO, manda a cambiar la contraseña;
 *  - convierte los errores en ApiError con el mensaje que mande el backend;
 *  - si una petición tarda, avisa que el servidor puede estar iniciando (Render gratis se duerme y tarda ~1 min en despertar),
 *    y corta las consultas (GET) que no responden a tiempo, para que la pantalla muestre un error con «Reintentar».
 */
import { API_BASE_URL, PAGINA_CAMBIO_CONTRASENA } from '../config.js';
import { obtenerToken, cerrarSesion, actualizarUsuario } from './session.js';

/** Las consultas se cortan después de este tiempo; guardar (POST/PUT/…) no se corta: el servidor podría estar haciéndolo igual. */
export const LIMITE_CONSULTA_MS = 90_000;
const AVISO_LENTO_MS = 4_000;
let pendientes = 0;
let temporizadorAviso = null;

/** Aviso abajo de la pantalla mientras haya una petición lenta. Sin DOM (pruebas en Node) no hace nada. */
function avisoLento(visible) {
  if (typeof document === 'undefined') return;
  const actual = document.getElementById('aviso-lento');
  if (!visible) { actual?.remove(); return; }
  if (actual) return;
  const el = document.createElement('div');
  el.id = 'aviso-lento';
  el.setAttribute('role', 'status');
  el.className = 'fixed bottom-4 left-1/2 z-50 w-[min(28rem,calc(100%-2rem))] -translate-x-1/2 rounded-grande bg-neutro-900 px-4 py-3 text-15 text-texto-sobre-oscuro shadow-lg';
  el.textContent = 'Conectando con el servidor… Si nadie lo usó en un rato, puede tardar hasta un minuto en iniciar.';
  document.body.append(el);
}

function empezar() {
  if (++pendientes === 1) temporizadorAviso = setTimeout(() => avisoLento(true), AVISO_LENTO_MS);
}
function terminar() {
  if (--pendientes > 0) return;
  clearTimeout(temporizadorAviso);
  avisoLento(false);
}

export class ApiError extends Error {
  /** @param {number} estado  @param {string} mensaje  @param {object} [detalle] cuerpo de error del backend */
  constructor(estado, mensaje, detalle) {
    super(mensaje);
    this.name = 'ApiError';
    this.estado = estado;
    this.detalle = detalle ?? null;
  }
}

/**
 * @param {string} ruta  Ruta relativa a la API, p. ej. '/clientes' o `/clientes/${id}`
 * @param {RequestInit & {cuerpo?: any, conSesion?: boolean}} opciones
 *        cuerpo: objeto que se envía como JSON.  conSesion: false para el login.
 *        limiteMs: tiempo máximo de una consulta (GET); por defecto LIMITE_CONSULTA_MS.
 */
export async function authFetch(ruta, { cuerpo, conSesion = true, headers, limiteMs = LIMITE_CONSULTA_MS, ...opciones } = {}) {
  const cabeceras = { Accept: 'application/json', ...headers };
  if (cuerpo !== undefined) cabeceras['Content-Type'] = 'application/json';
  if (conSesion) {
    const token = obtenerToken();
    if (token) cabeceras.Authorization = `Bearer ${token}`;
  }

  const consulta = (opciones.method ?? 'GET').toUpperCase() === 'GET';
  const signal = consulta ? AbortSignal.timeout(limiteMs) : opciones.signal;
  let respuesta;
  empezar();
  try {
    respuesta = await fetch(`${API_BASE_URL}${ruta}`, {
      ...opciones,
      signal,
      headers: cabeceras,
      body: cuerpo !== undefined ? JSON.stringify(cuerpo) : opciones.body,
    });
  } catch (error) {
    if (error.name === 'TimeoutError') {
      throw new ApiError(0, 'El servidor no respondió a tiempo. Puede estar iniciando: intente de nuevo en un momento.', { codigo: 'SIN_RESPUESTA' });
    }
    throw new ApiError(0, 'No hay conexión con el servidor. Revise el internet e intente de nuevo.', { causa: error.message });
  } finally {
    terminar();
  }

  if (respuesta.status === 401 && conSesion) {
    cerrarSesion('expirada');
    throw new ApiError(401, 'La sesión expiró.');
  }

  let texto;
  try {
    texto = await respuesta.text();
  } catch (error) {
    // El límite de la consulta también corta la lectura del cuerpo
    throw new ApiError(0, 'El servidor no respondió a tiempo. Puede estar iniciando: intente de nuevo en un momento.', { codigo: 'SIN_RESPUESTA', causa: error.message });
  }
  let datos = null;
  try {
    datos = texto ? JSON.parse(texto) : null;
  } catch {
    datos = { mensaje: respuesta.ok ? undefined : `Error ${respuesta.status}`, texto };
  }

  // Contraseña temporal: la API no deja hacer nada más hasta cambiarla
  if (respuesta.status === 403 && datos?.codigo === 'CAMBIO_CONTRASENA_REQUERIDO') {
    actualizarUsuario({ debeCambiarContrasena: true });
    window.location.replace(PAGINA_CAMBIO_CONTRASENA);
  }

  if (!respuesta.ok) {
    // Formato de error acordado con el backend: { "mensaje": "...", ... } (ver docs/contrato-api.md)
    throw new ApiError(respuesta.status, datos?.mensaje ?? `Error ${respuesta.status}`, datos);
  }
  return datos;
}
