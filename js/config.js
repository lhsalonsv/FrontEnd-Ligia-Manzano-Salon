/**
 * config.js — Ligia Manzano Salón
 * Único lugar donde vive la URL de la API y los interruptores de datos de prueba.
 */

// Live Server a veces abre en 127.0.0.2, 127.0.0.3...: todo 127.x es esta misma computadora
const esLocal = window.location.hostname === 'localhost' || window.location.hostname.startsWith('127.');

/**
 * Solo en esta computadora (localhost), para probar contra la API real sin tocar el código que se sube:
 *   localStorage 'lms.api'          → otra URL base, p. ej. '/api' con el proxy local .claude/servidor_api.py
 *   localStorage 'lms.datos-prueba' → '{"auth": false, "clientes": false}': apaga esos interruptores
 * En Vercel no se leen.
 */
const enLocal = (clave) => {
  try { return esLocal ? localStorage.getItem(clave) : null; } catch { return null; }
};

/** URL base del backend (Spring Boot). En local apunta al puerto 8080; en producción, a Render. */
export const API_BASE_URL = enLocal('lms.api') || (esLocal
  ? 'http://localhost:8080/api'
  : 'https://ligia-manzano-api.onrender.com/api');

/**
 * Datos de prueba por servicio.
 * true  = el servicio responde con los datos de js/mocks/ (no llama al backend).
 * false = llama a la API real.
 * Cuando Katherine publique un endpoint, se cambia a false solo ese servicio; los controladores no cambian.
 */
export const DATOS_PRUEBA = {
  auth: true,
  clientes: true,
  servicios: true,
  empleados: true,
  inventario: true,
  compras: true,
  configuracion: true,
  bitacora: true,
  catalogos: true,
  librosIva: true,
  registroInventario: true,
  inventarioFisico: true,
  contabilidad: true,
  ventas: true,
  // Reporte de ventas (GET /api/reportes/ventas).
  reportes: true,
  // Agenda del salón: citas, estados y cobro de la cita (GET /api/agenda, /api/citas).
  agenda: true,
  // Facturación: documentos del día, anular, nota de crédito, correo, contingencia (GET /api/dtes, POST /api/dtes/{id}/…).
  facturacion: true,
  // Fase 3 de contabilidad (migración 1.10): Contabilizar, impuestos del mes, resumen del F-07, liquidaciones de tarjeta,
  // última cuenta del proveedor y PATCH de cuentas de una compra. Aparte de `contabilidad`, `librosIva` y `compras`
  // para poder probar esos módulos con la API mientras la fase 3 sigue en datos de prueba.
  contabilizacion: true,
  // Comisiones, planilla quincenal, aguinaldo y Quincena 25 (migración 1.16; GET /api/planillas/quincena, /api/prestaciones).
  planilla: true,
  // Plantillas de promociones, sus fechas y el descuento por línea del Punto de venta (migración 1.17; GET /api/promociones).
  promociones: true,
};

/**
 * Módulos que la API de Render ya tiene (Katherine: los 13 primeros el 27 nov; Punto de venta, Agenda, Reportes y
 * Facturación el 2 dic; la fase 3 de contabilidad desde el 28 nov; Comisiones y planilla el 17 dic; Promociones el 25 dic). En Vercel van contra la API real;
 * en esta computadora siguen con los datos de prueba, salvo que 'lms.datos-prueba' diga otra cosa.
 */
export const EN_API = ['auth', 'clientes', 'servicios', 'empleados', 'inventario', 'compras', 'configuracion', 'bitacora',
  'catalogos', 'librosIva', 'registroInventario', 'inventarioFisico', 'contabilidad', 'ventas', 'agenda', 'reportes', 'facturacion',
  'contabilizacion', 'planilla', 'promociones'];
if (!esLocal) for (const modulo of EN_API) DATOS_PRUEBA[modulo] = false;
try {
  Object.assign(DATOS_PRUEBA, JSON.parse(enLocal('lms.datos-prueba') || '{}'));
} catch { /* un JSON mal escrito no rompe la página: quedan los datos de prueba */ }

/** Comisiones y planilla se ve en Vercel hasta que la API la tenga ('planilla' en EN_API): nunca con sueldos de prueba. */
export const PLANILLA_LISTA = esLocal || !DATOS_PRUEBA.planilla;

/**
 * Lo mismo para Promociones: sin la API no salen el menú ni los precios rebajados (serían de prueba, en facturas de verdad), y el
 * descuento de cada línea se manda sumado en el `descuento` de la venta, que es lo que la API de antes entiende.
 */
export const PROMOCIONES_LISTAS = esLocal || !DATOS_PRUEBA.promociones;

/** Minutos sin uso antes de cerrar la sesión (lo dice la pantalla de login). */
export const MINUTOS_INACTIVIDAD = 30;

/** Página a la que se entra después de iniciar sesión. */
export const PAGINA_INICIO = 'inicio.html';
export const PAGINA_LOGIN = 'index.html';
export const PAGINA_CAMBIO_CONTRASENA = 'cambiar-contrasena.html';

/** Largo mínimo de la contraseña nueva. Propuesta de 12 (falta que el salón lo confirme); el backend también lo revisa. */
export const CONTRASENA_MINIMA = 12;
