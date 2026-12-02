/**
 * dteCompra.js — Ligia Manzano Salón
 * Lee la factura electrónica (DTE) que manda el proveedor y la deja lista para llenar "Registrar compra".
 * Funciones puras, sin DOM: las usa comprasController y las prueba tests/dteCompra.test.js.
 */

const NO_ES_DTE = 'Este archivo no es una factura electrónica de Hacienda.';
const TIPOS = { '03': 'CCF', '01': 'FACTURA', '05': 'NC', '06': 'ND' };

const redondear = (n, d) => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d;
const soloDigitos = (t) => String(t ?? '').replace(/\D/g, '');

/** JWS firmado (xxx.yyy.zzz): el DTE va en la parte del medio, en base64url con UTF-8. */
function decodificarJws(texto) {
  const b64 = texto.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
  const bytes = Uint8Array.from(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, '=')), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** Texto del archivo → objeto DTE (JSON, JSON firmado, envuelto en dteJson/documento/dte, o JWS). */
export function leerArchivoDte(texto) {
  let objeto;
  try {
    const t = String(texto ?? '').replace(/^﻿/, '').trim();
    objeto = /^[\w-]+\.[\w-]+\.[\w-]*$/.test(t) ? decodificarJws(t) : JSON.parse(t);
    for (const clave of ['dteJson', 'documento', 'dte']) {
      if (!objeto?.identificacion && objeto?.[clave]) objeto = typeof objeto[clave] === 'string' ? JSON.parse(objeto[clave]) : objeto[clave];
    }
  } catch {
    throw new Error(NO_ES_DTE);
  }
  if (!objeto?.identificacion || !Array.isArray(objeto.cuerpoDocumento)) throw new Error(NO_ES_DTE);
  return objeto;
}

/** DTE → lo que necesita el formulario de compra. */
export function datosDeDte(dte) {
  const id = dte.identificacion;
  const tipo = TIPOS[id.tipoDte];
  if (!tipo) throw new Error('Solo se cargan créditos fiscales, facturas y notas de crédito o débito.');
  const avisos = [];
  const resumen = dte.resumen ?? {};
  const items = dte.cuerpoDocumento.map((l) => {
    const exento = (l.ventaExenta ?? 0) > 0 && !(l.ventaGravada > 0);
    const monto = redondear((l.ventaGravada ?? 0) + (l.ventaNoSuj ?? 0) + (exento ? l.ventaExenta : 0), 2);
    const cantidad = Number(l.cantidad) || 0;
    if (!Number.isInteger(cantidad)) avisos.push(`La cantidad de "${l.descripcion}" no es un número entero: corríjala.`);
    return {
      codigo: l.codigo ?? null, descripcion: String(l.descripcion ?? '').trim(), cantidad,
      costoUnitario: cantidad ? redondear(monto / cantidad, 4) : 0, monto, exento,
    };
  });
  return {
    tipoDocumentoProveedor: tipo,
    numeroDocumentoProveedor: id.numeroControl,
    codigoGeneracionProveedor: String(id.codigoGeneracion ?? '').toUpperCase(),
    fechaCompra: id.fecEmi,
    emisor: { nit: soloDigitos(dte.emisor?.nit), nrc: soloDigitos(dte.emisor?.nrc), nombre: dte.emisor?.nombre ?? '', nombreComercial: dte.emisor?.nombreComercial ?? null,
      // para "Crear proveedor con estos datos"
      telefono: dte.emisor?.telefono ?? null, correo: dte.emisor?.correo ?? null, direccion: dte.emisor?.direccion?.complemento ?? null },
    receptorNit: soloDigitos(dte.receptor?.nit ?? dte.receptor?.numDocumento),
    exentas: redondear((resumen.totalExenta ?? 0) + (resumen.totalNoSuj ?? 0), 2),
    percepcion: (resumen.ivaPerci1 ?? resumen.ivaPerci ?? 0) > 0,
    totalPagar: resumen.totalPagar ?? resumen.montoTotalOperacion ?? 0,
    relacionado: dte.documentoRelacionado?.[0]?.numeroDocumento ?? null,
    items,
    avisos,
  };
}

const sinEspacios = (t) => String(t ?? '').replace(/\s+/g, '').toUpperCase();
const nombreNormal = (t) => String(t ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toUpperCase();

/** Cada item con `idProducto` (por código y luego por nombre exacto) o null. */
export function emparejar(items, productos) {
  return items.map((item) => {
    const codigo = sinEspacios(item.codigo);
    const nombre = nombreNormal(item.descripcion);
    const producto = (codigo && productos.find((p) => sinEspacios(p.codigo) === codigo))
      || (nombre && productos.find((p) => nombreNormal(p.nombreProducto) === nombre));
    return { ...item, idProducto: producto ? producto.idProducto : null };
  });
}
