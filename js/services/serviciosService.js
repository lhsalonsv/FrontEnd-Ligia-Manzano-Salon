/**
 * serviciosService.js — Ligia Manzano Salón
 * Catálogo de servicios (tb_servicios) y especialidades. Contrato en docs/contrato-api.md → "Servicios".
 *
 *   GET   /api/servicios                 → { comisionServicioPct, ivaPct, servicios: [servicio] }  (activos e inactivos)
 *   GET   /api/servicios/{id}            → servicio + vecesEsteMes, tieneVentas, quienes
 *   POST  /api/servicios | PUT /api/servicios/{id}
 *   PATCH /api/servicios/{id}/activo     { activo }
 *   GET   /api/especialidades            → [{ idEspecialidad, nombreEspecialidad, empleados }]
 *   POST  /api/especialidades            { nombreEspecialidad } → 201 { idEspecialidad, nombreEspecialidad, empleados: [] }
 *   PUT | DELETE /api/especialidades/{id}  → 200 | 204 (409 si la usa algún servicio o empleado)
 */
import { DATOS_PRUEBA } from '../config.js';
import { authFetch, ApiError } from '../utils/authFetch.js';
import { SERVICIOS_PRUEBA, ESPECIALIDADES_PRUEBA, PARAMETROS_PRUEBA } from '../mocks/servicios.js';

export async function listarServicios() {
  if (DATOS_PRUEBA.servicios) {
    await esperar();
    return { ...PARAMETROS_PRUEBA, servicios: structuredClone(servicios) };
  }
  return authFetch('/servicios');
}

export async function obtenerServicio(idServicio) {
  if (DATOS_PRUEBA.servicios) return obtenerPrueba(idServicio);
  return authFetch(`/servicios/${idServicio}`);
}

/** Crea (sin idServicio) o actualiza. Cambiar el precio no toca ventas pasadas: cada venta guarda su precio. */
export async function guardarServicio(datos, idServicio = null) {
  if (DATOS_PRUEBA.servicios) return guardarPrueba(datos, idServicio);
  return idServicio
    ? authFetch(`/servicios/${idServicio}`, { method: 'PUT', cuerpo: datos })
    : authFetch('/servicios', { method: 'POST', cuerpo: datos });
}

/** Los servicios no se borran (tienen ventas): se desactivan y dejan de salir en la agenda y el POS. */
export async function cambiarActivo(idServicio, activo) {
  if (DATOS_PRUEBA.servicios) {
    await esperar();
    buscar(idServicio).activo = activo;
    return obtenerPrueba(idServicio);
  }
  return authFetch(`/servicios/${idServicio}/activo`, { method: 'PATCH', cuerpo: { activo } });
}

export async function listarEspecialidades() {
  if (DATOS_PRUEBA.servicios) return structuredClone(especialidades);
  return authFetch('/especialidades');
}

/** Si el salón abre otra área (p. ej. Maquillaje), se agrega desde el formulario del servicio. 409 si ya existe. */
export async function crearEspecialidad(nombreEspecialidad) {
  if (DATOS_PRUEBA.servicios) {
    await esperar();
    const sinAcentos = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
    if (especialidades.some((e) => sinAcentos(e.nombreEspecialidad) === sinAcentos(nombreEspecialidad))) {
      throw new ApiError(409, 'Esa especialidad ya existe.', { campos: { nombreEspecialidad: 'Esa especialidad ya existe.' } });
    }
    const nueva = { idEspecialidad: Math.max(0, ...especialidades.map((e) => e.idEspecialidad)) + 1, nombreEspecialidad, empleados: [] };
    especialidades.push(nueva);
    return structuredClone(nueva);
  }
  return authFetch('/especialidades', { method: 'POST', cuerpo: { nombreEspecialidad } });
}

/** PUT /especialidades/{id} { nombreEspecialidad } → 200. 409 si el nombre ya existe. */
export async function renombrarEspecialidad(idEspecialidad, nombreEspecialidad) {
  if (!DATOS_PRUEBA.servicios) return authFetch(`/especialidades/${idEspecialidad}`, { method: 'PUT', cuerpo: { nombreEspecialidad } });
  await esperar();
  const actual = especialidades.find((e) => e.idEspecialidad === Number(idEspecialidad));
  if (!actual) throw new ApiError(404, 'No se encontró la especialidad.');
  const sinAcentos = (t) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  if (especialidades.some((e) => e !== actual && sinAcentos(e.nombreEspecialidad) === sinAcentos(nombreEspecialidad))) {
    throw new ApiError(409, 'Esa especialidad ya existe.', { codigo: 'ESPECIALIDAD_DUPLICADA', campos: { nombreEspecialidad: 'Esa especialidad ya existe.' } });
  }
  actual.nombreEspecialidad = nombreEspecialidad;
  return structuredClone(actual);
}

/** DELETE /especialidades/{id} → 204. 409 si algún servicio o empleado la usa. */
export async function borrarEspecialidad(idEspecialidad) {
  if (!DATOS_PRUEBA.servicios) return authFetch(`/especialidades/${idEspecialidad}`, { method: 'DELETE' });
  await esperar();
  const id = Number(idEspecialidad);
  const actual = especialidades.find((e) => e.idEspecialidad === id);
  const usan = servicios.filter((x) => x.idEspecialidad === id).length;
  const personas = actual?.empleados.length ?? 0;
  if (usan || personas) {
    // Cuentan también los servicios inactivos: siguen apuntando a la especialidad
    const quienes = [usan && `${usan} ${usan === 1 ? 'servicio' : 'servicios'} (con los inactivos)`, personas && `${personas} ${personas === 1 ? 'empleada' : 'empleadas'}`].filter(Boolean).join(' y ');
    throw new ApiError(409, `La usan ${quienes}: cámbieles la especialidad antes de borrarla.`, { codigo: 'ESPECIALIDAD_EN_USO' });
  }
  especialidades.splice(especialidades.indexOf(actual), 1);
}

// --- Datos de prueba ---------------------------------------------------------
const esperar = () => new Promise((r) => setTimeout(r, 200));
const servicios = structuredClone(SERVICIOS_PRUEBA);
const especialidades = structuredClone(ESPECIALIDADES_PRUEBA);

function buscar(idServicio) {
  const encontrado = servicios.find((x) => x.idServicio === Number(idServicio));
  if (!encontrado) throw new ApiError(404, 'No se encontró el servicio.');
  return encontrado;
}

async function obtenerPrueba(idServicio) {
  await esperar();
  const servicio = structuredClone(buscar(idServicio));
  const especialidad = especialidades.find((e) => e.idEspecialidad === servicio.idEspecialidad);
  // quién lo hace: los de la especialidad, con cuántas veces lo hicieron este mes
  servicio.quienes = (especialidad?.empleados ?? []).map((e, i) => ({
    ...e, vecesEsteMes: Math.max(servicio.vecesEsteMes - i * 2, 0),
  }));
  return servicio;
}

async function guardarPrueba(datos, idServicio) {
  await esperar();
  const repetido = servicios.find((x) => x.nombreServicio.toLowerCase() === datos.nombreServicio.toLowerCase()
    && x.idServicio !== Number(idServicio));
  if (repetido) {
    throw new ApiError(409, 'Ya existe un servicio con ese nombre.', { campos: { nombreServicio: 'Ya existe un servicio con ese nombre.' } });
  }
  if (idServicio) {
    Object.assign(buscar(idServicio), datos);
    return obtenerPrueba(idServicio);
  }
  const nuevo = { ...datos, idServicio: Math.max(...servicios.map((x) => x.idServicio)) + 1, activo: true, vecesEsteMes: 0, tieneVentas: false };
  servicios.push(nuevo);
  return obtenerPrueba(nuevo.idServicio);
}
