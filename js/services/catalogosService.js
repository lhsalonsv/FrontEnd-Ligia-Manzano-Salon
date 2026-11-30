/**
 * catalogosService.js — Ligia Manzano Salón
 * Catálogos de Hacienda que usan los formularios (crédito fiscal, proveedores, empleados).
 *
 *   GET /api/catalogos/actividades → [{ codActividad, descripcion }]
 *   GET /api/catalogos/distritos   → [{ idDistrito, distrito, municipio, departamento }]
 *   GET /api/catalogos/unidades-medida → [{ codUnidadMedida, nombre }]   (CAT-014)
 *
 * Casi nunca cambian, así que se piden una vez por página.
 */
import { DATOS_PRUEBA } from '../config.js';
import { authFetch } from '../utils/authFetch.js';
import { ACTIVIDADES_PRUEBA, DISTRITOS_PRUEBA, UNIDADES_PRUEBA } from '../mocks/catalogos.js';

const guardados = {};

function pedir(nombre, prueba) {
  guardados[nombre] ??= DATOS_PRUEBA.catalogos
    ? Promise.resolve(prueba)
    : authFetch(`/catalogos/${nombre}`).catch((error) => {
      delete guardados[nombre]; // que el siguiente intento vuelva a pedirlo
      throw error;
    });
  return guardados[nombre];
}

// Ordenados aquí, vengan como vengan de la API: las actividades por código (96020 queda cerca de 96010) y los
// distritos por departamento, municipio y nombre, para encontrarlos rápido en las listas.
const porTexto = (...claves) => (a, b) => claves.reduce((r, k) => r || String(a[k]).localeCompare(String(b[k]), 'es'), 0);
export const listarActividades = () => pedir('actividades', ACTIVIDADES_PRUEBA).then((l) => l.toSorted(porTexto('codActividad')));
export const listarDistritos = () => pedir('distritos', DISTRITOS_PRUEBA).then((l) => l.toSorted(porTexto('departamento', 'municipio', 'distrito')));
export const listarUnidadesMedida = () => pedir('unidades-medida', UNIDADES_PRUEBA);
