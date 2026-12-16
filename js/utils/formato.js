/**
 * formato.js — Ligia Manzano Salón
 * Cómo se muestran dinero, fechas y nombres en todas las pantallas.
 */

/** Escapa texto que viene de la API antes de meterlo en innerHTML. */
export const escapar = (texto) =>
  String(texto ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** 'Carmen Aguilar' → 'CA' */
export const iniciales = (nombre) =>
  String(nombre ?? '?').split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0].toUpperCase()).join('');

const DINERO = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
/** 684 → '$684.00' (El Salvador usa dólares con punto decimal) */
export const dinero = (monto) => DINERO.format(Number(monto ?? 0));

/** Número con separador de miles: 1248 → '1,248' */
export const numero = (n) => new Intl.NumberFormat('en-US').format(n ?? 0);
/** «1 servicio», «3 servicios». */
export const plural = (n, uno, varios) => `${numero(n)} ${n === 1 ? uno : varios}`;

export const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

/** '2026-12-15' o un Date → Date en hora local (sin el desfase de UTC que da new Date('2026-12-15')). */
function aFecha(valor) {
  if (valor instanceof Date) return valor;
  return /^\d{4}-\d{2}-\d{2}$/.test(valor) ? new Date(`${valor}T00:00:00`) : new Date(valor);
}

const mismoDia = (a, b) => a.toDateString() === b.toDateString();

/** Fecha local 'AAAA-MM-DD' (hoy si no se pasa nada), más `dias` días. toISOString daría la de UTC. */
export function fechaIso(valor = new Date(), dias = 0) {
  const f = new Date(aFecha(valor));
  f.setDate(f.getDate() + dias);
  return `${f.getFullYear()}-${String(f.getMonth() + 1).padStart(2, '0')}-${String(f.getDate()).padStart(2, '0')}`;
}

/** 'Hoy', '12 dic' o '12 dic 2025' si es de otro año. */
export function fechaCorta(valor) {
  if (!valor) return '—';
  const f = aFecha(valor);
  const hoy = new Date();
  if (mismoDia(f, hoy)) return 'Hoy';
  const texto = `${f.getDate()} ${MESES[f.getMonth()].slice(0, 3)}`;
  return f.getFullYear() === hoy.getFullYear() ? texto : `${texto} ${f.getFullYear()}`;
}

/** '18 de septiembre' (con el año si no es este). */
export function fechaLarga(valor) {
  const f = aFecha(valor);
  const texto = `${f.getDate()} de ${MESES[f.getMonth()]}`;
  return f.getFullYear() === new Date().getFullYear() ? texto : `${texto} de ${f.getFullYear()}`;
}

/** 'Hoy, 7:43 a. m.' o '2 dic, 9:15 a. m.' (último acceso, último cambio). */
export function fechaHora(valor) {
  const f = aFecha(valor);
  return `${fechaCorta(f)}, ${f.toLocaleTimeString('es-SV', { hour: 'numeric', minute: '2-digit' })}`;
}

/** 'Hoy 2:00 p. m.' o '19 dic' (para citas: la hora solo importa si es hoy). */
export function fechaCita(valor) {
  const f = aFecha(valor);
  if (!mismoDia(f, new Date())) return fechaCorta(f);
  return `Hoy ${f.toLocaleTimeString('es-SV', { hour: 'numeric', minute: '2-digit', hour12: true })}`;
}

/** 90 → '1 h 30', 60 → '1 h', 45 → '45 min', null → '—' */
export function duracion(minutos) {
  if (!minutos) return '—';
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  if (!h) return `${m} min`;
  return m ? `${h} h ${String(m).padStart(2, '0')}` : `${h} h`;
}

/**
 * ¿El DUI existe? Sus 9 dígitos (con o sin guion): el último es verificador. Los 8 primeros se multiplican por
 * 9, 8, 7, 6, 5, 4, 3 y 2 y se suman; el verificador es (10 − suma % 10) % 10. 21415455 → 126 → 4.
 * Hacienda lo revisa (rechazo 096) aunque el esquema JSON no lo diga; la API también (Katherine, 7 dic).
 */
export function duiValido(dui) {
  const d = String(dui ?? '').replace(/\D/g, '');
  if (d.length !== 9) return false;
  const suma = [...d.slice(0, 8)].reduce((s, c, i) => s + Number(c) * (9 - i), 0);
  return (10 - (suma % 10)) % 10 === Number(d[8]);
}
export const DUI_INVALIDO = 'Ese DUI no existe: revise el último dígito.';

/** NIT de 14 dígitos → 0614-120318-102-5; de 9 (DUI) → 01234567-8. Se guardan sin guiones. */
export function nitConGuiones(nit) {
  const d = String(nit ?? '').replace(/\D/g, '');
  if (d.length === 14) return `${d.slice(0, 4)}-${d.slice(4, 10)}-${d.slice(10, 13)}-${d.slice(13)}`;
  if (d.length === 9) return `${d.slice(0, 8)}-${d.slice(8)}`;
  return d;
}

/** NRC → 245871-3 (el guion va antes del último dígito). */
export const nrcConGuion = (nrc) => (nrc && nrc.length > 1 ? `${nrc.slice(0, -1)}-${nrc.slice(-1)}` : nrc ?? '');

/** Líneas del negocio para el encabezado de un Excel: nombre, NIT y NRC; sin emisor, el nombre del salón. */
export const lineasNegocio = (emisor) => (emisor ? [emisor.nombre, `NIT ${nitConGuiones(emisor.nit)} · NRC ${nrcConGuion(emisor.nrc)}`] : ['Ligia Manzano Salón']);

/** 'marzo de 2025' */
export const mesAnio = (valor) => {
  const f = aFecha(valor);
  return `${MESES[f.getMonth()]} de ${f.getFullYear()}`;
};
