/**
 * promocionesService.js — Ligia Manzano Salón
 * Plantillas de promociones y sus fechas. Contrato en docs/contrato-api.md → "Promociones". Solo Administradora y Recepción.
 *
 *   GET    /api/promociones                        → todas, con sus artículos y fechas (son pocas: el frontend filtra y arma el calendario)
 *   POST   /api/promociones · PUT /api/promociones/{id}   { nombre, tipo, valor, lleva, paga, alcance, ids } → la promoción
 *   PATCH  /api/promociones/{id}/activo            { activo }
 *   POST   /api/promociones/{id}/fechas · PUT /api/promociones/{id}/fechas/{idFecha}   { desde, hasta, dias } → la promoción
 *   DELETE /api/promociones/{id}/fechas/{idFecha}  → la promoción
 */
import { DATOS_PRUEBA } from '../config.js';
import { authFetch } from '../utils/authFetch.js';
import { PROMOCIONES_PRUEBA } from '../mocks/promociones.js';

const ruta = (id, resto = '') => `/promociones/${id}${resto}`;

export async function listarPromociones() {
  return DATOS_PRUEBA.promociones ? prueba((lista) => lista) : authFetch('/promociones');
}

export async function guardarPromocion(datos, id = null) {
  if (!DATOS_PRUEBA.promociones) return authFetch(id ? ruta(id) : '/promociones', { method: id ? 'PUT' : 'POST', cuerpo: datos });
  return prueba((lista) => {
    if (id) return Object.assign(buscar(lista, id), datos);
    const nueva = { idPromocion: siguiente(lista, 'idPromocion'), ...datos, activo: true, fechas: [] };
    lista.push(nueva);
    return nueva;
  });
}

export async function cambiarActivoPromocion(id, activo) {
  if (!DATOS_PRUEBA.promociones) return authFetch(ruta(id, '/activo'), { method: 'PATCH', cuerpo: { activo } });
  return prueba((lista) => Object.assign(buscar(lista, id), { activo }));
}

export async function guardarFechas(id, fechas, idFecha = null) {
  if (!DATOS_PRUEBA.promociones) return authFetch(ruta(id, `/fechas${idFecha ? `/${idFecha}` : ''}`), { method: idFecha ? 'PUT' : 'POST', cuerpo: fechas });
  return prueba((lista) => {
    const promo = buscar(lista, id);
    if (idFecha) Object.assign(promo.fechas.find((f) => f.idFecha === idFecha), fechas);
    else promo.fechas.push({ idFecha: siguiente(lista.flatMap((p) => p.fechas), 'idFecha'), ...fechas });
    return promo;
  });
}

export async function quitarFechas(id, idFecha) {
  if (!DATOS_PRUEBA.promociones) return authFetch(ruta(id, `/fechas/${idFecha}`), { method: 'DELETE' });
  return prueba((lista) => {
    const promo = buscar(lista, id);
    promo.fechas = promo.fechas.filter((f) => f.idFecha !== idFecha);
    return promo;
  });
}

// --- Datos de prueba ---------------------------------------------------------
// En sessionStorage: lo que se crea en Promociones se ve también en el Punto de venta.
const CLAVE = 'lms.prueba-promociones';
const buscar = (lista, id) => lista.find((p) => p.idPromocion === Number(id));
const siguiente = (xs, clave) => Math.max(0, ...xs.map((x) => x[clave])) + 1;

async function prueba(fn) {
  await new Promise((r) => setTimeout(r, 200));
  const lista = JSON.parse(sessionStorage.getItem(CLAVE) ?? 'null') ?? structuredClone(PROMOCIONES_PRUEBA);
  const respuesta = structuredClone(fn(lista));
  sessionStorage.setItem(CLAVE, JSON.stringify(lista));
  return respuesta;
}
