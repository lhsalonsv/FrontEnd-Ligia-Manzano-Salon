/**
 * codigos.js — Ligia Manzano Salón
 * Códigos de servicios y productos como en el sistema anterior del salón: una letra y un número (S104, C047, V180).
 * Contrato: docs/contrato-api.md → "Servicios" (párrafo Códigos). La API es la que vale; esto valida el formulario y
 * arma la serie en los datos de prueba (igual que fn_siguiente_codigo de la migración 1.11). Prueba: npm test
 */

/** Mayúsculas y sin espacios, como lo guarda la API. */
export const normalizarCodigo = (texto) => String(texto ?? '').toUpperCase().replace(/\s+/g, '');

/** null si está bien; si no, el mensaje del campo. */
export const revisarCodigo = (codigo) => (/^[A-Z0-9-]{1,25}$/.test(codigo) ? null : 'Hasta 25 letras, números o guiones.');

/** La letra de una especialidad: A a Z sin la V, que es de los productos. */
export const revisarLetra = (letra) => (/^[A-UW-Z]$/.test(letra) ? null : 'Una letra de la A a la Z, sin la V (es de los productos).');

/** Último código de cada serie en el sistema anterior (parámetro CODIGOS_SISTEMA_ANTERIOR). */
export const CODIGOS_SISTEMA_ANTERIOR = ['B009', 'C047', 'D006', 'M007', 'O001', 'P012', 'S104', 'U014', 'V180'];

/**
 * Siguiente código de la serie `letra`: el mayor <letra> seguido de números entre `codigos` y el sistema anterior, + 1,
 * con al menos 3 dígitos (S105; después de S999, S1000). null si no hay letra.
 */
export function siguienteCodigo(letra, codigos, anteriores = CODIGOS_SISTEMA_ANTERIOR) {
  if (!letra) return null;
  const patron = new RegExp(`^${letra}(\\d{1,9})$`);
  const mayor = Math.max(0, ...[...codigos, ...anteriores].map((c) => Number(patron.exec(c ?? '')?.[1] ?? 0)));
  return `${letra}${String(mayor + 1).padStart(3, '0')}`;
}
