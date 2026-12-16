/**
 * librosIva.js — Ligia Manzano Salón
 * Filas que van en el libro legal pero no en el anexo de Hacienda (auditor, 15 dic). Se arman con las otras listas
 * de GET /api/libros-iva y llevan lineaCsv: null, así el archivo para Hacienda las omite.
 * Prueba: npm test
 */
import { centavos } from './calculos.js';

const sinGuiones = (t) => String(t ?? '').replace(/-/g, '');

/** Un CCF o una NC invalidada en su mismo mes: el libro la muestra como ANULADO, en 0, para que no falte ese número. */
const filaAnulada = (a) => ({
  idDte: a.idDte, fecha: a.fechaDocumento, tipoDocumento: a.tipoDocumento, numeroResolucion: sinGuiones(a.numeroResolucion),
  serie: a.serie, numeroDocumento: sinGuiones(a.codigoGeneracion), nitNrc: '', nrc: '', dui: '', nombre: 'ANULADO',
  ventasExentas: 0, ventasNoSujetas: 0, ventasGravadas: 0, debitoFiscal: 0, totalVentas: 0, ivaRetenido: 0, ivaPercibido: 0,
  signo: 1, esAnulado: true, lineaCsv: null,
});

/** Una liquidación de tarjeta (DTE 09): en el libro de compras solo lleva el anticipo del 2 % y no suma al total. */
const filaAnticipo = (l) => ({
  idLiquidacion: l.idLiquidacion, fecha: l.fecha, tipoDocumento: '09', numeroDocumento: l.numeroDocumento,
  nitNrc: l.nit, nrc: l.nrc, dui: l.dui, nombre: l.nombre,
  comprasExentas: 0, comprasGravadas: 0, creditoFiscal: 0, totalCompras: 0, ivaPercibido: 0, totalDocumento: 0,
  anticipoIva: l.anticipoIva, signo: 1, lineaCsv: null,
});

/** El total del libro es lo que pagó el cliente: sin el 1 % que retuvo (Javier, 15 dic). El del anexo, en lineaCsv, no lo resta. */
const conTotalDelLibro = (r) => ({ ...r, totalVentas: centavos(r.totalVentas - (r.ivaRetenido ?? 0) + (r.ivaPercibido ?? 0)) });

/** Las filas del anexo más las del libro, por fecha (las del mismo día quedan en su orden) y numeradas de nuevo. */
const juntar = (filas, otras) => (otras.length
  ? [...filas, ...otras].sort((a, b) => a.fecha.localeCompare(b.fecha)).map((r, i) => ({ ...r, correlativo: i + 1 }))
  : filas);

/** La respuesta de la API con las filas que solo van en el libro. `anticipos` falta mientras la API no tenga la migración 1.14. */
export function conFilasDelLibro(datos) {
  const anuladas = datos.anulados.filter((a) => a.tipoDocumento !== '01' && a.fechaDocumento.startsWith(datos.periodo));
  return {
    ...datos,
    ventasContribuyentes: juntar(datos.ventasContribuyentes.map(conTotalDelLibro), anuladas.map(filaAnulada)),
    compras: juntar(datos.compras, (datos.anticipos ?? []).map(filaAnticipo)),
  };
}
