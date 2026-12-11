/**
 * dteImprimirController.js — Ligia Manzano Salón
 * Representación gráfica del DTE (factura, crédito fiscal o nota de crédito), con el QR de consulta pública.
 * Por defecto en ticket de 72 mm (el salón solo tiene ticketera); con &formato=carta, en hoja carta vertical con los campos
 * y el orden del Manual Funcional V2.0 (cap. XXII).
 *
 * URL: dte-imprimir.html?id=<idDte>[&formato=carta]. Se abre desde Facturación y desde el POS. Solo PROCESADO y CONTINGENCIA.
 */
import { exigirSesion } from '../utils/session.js';
import { icono } from '../utils/icons.js';
import { escapar, nitConGuiones, nrcConGuion } from '../utils/formato.js';
import { fechaDMY, montoHoja as monto } from '../utils/hojas.js';
import { NOMBRE_DTE, ESTADO_DTE, urlConsulta, documentoReceptor } from '../utils/dte.js';
import { obtenerDte } from '../services/facturacionService.js';
import { listarUnidadesMedida } from '../services/catalogosService.js';

const sesion = exigirSesion();
const $ = (id) => document.getElementById(id);

const CONDICION = { 1: 'Contado', 2: 'A crédito', 3: 'Otro' };
const vacio = (v) => (v === null || v === undefined || v === '' ? '—' : escapar(v));

const aviso = (icon, clase, html) => { $('hojas').innerHTML = `<div class="aviso ${clase} mx-auto max-w-xl">${icono(icon)}<p>${html}</p></div>`; };

/** Pareja "rótulo: valor" (el valor ya viene escapado). */
const par = (rotulo, valor) => `<p><span class="text-texto-secundario">${rotulo}:</span> <b class="font-semibold">${valor}</b></p>`;
const seccion = (titulo, cuerpo) => `<section class="dte-seccion"><h2>${titulo}</h2>${cuerpo}</section>`;

function qrSvg(url) {
  const q = window.qrcode(0, 'M');
  q.addData(url);
  q.make();
  return q.createSvgTag({ cellSize: 3, margin: 0, scalable: true });
}

function htmlEmisor(e, ubicacion) {
  const dir = [e.direccion?.complemento, ubicacion].filter(Boolean).join(', ');
  return seccion('Emisor', `<div class="grid grid-cols-2 gap-x-4">
    ${par('Nombre', vacio(e.nombre))}${par('Nombre comercial', vacio(e.nombreComercial))}
    ${par('NIT', e.nit ? escapar(nitConGuiones(e.nit)) : '—')}${par('NRC', e.nrc ? escapar(nrcConGuion(e.nrc)) : '—')}
    ${par('Actividad económica', vacio(e.descActividad))}${par('Dirección', vacio(dir))}
    ${par('Teléfono', vacio(e.telefono))}${par('Correo', vacio(e.correo))}</div>`);
}

function htmlReceptor(r, ubicacion, tipoDte) {
  r = r ?? {};
  const doc = documentoReceptor(r);
  const documento = doc ? par(escapar(doc.etiqueta), escapar(doc.numero)) : par('Documento', vacio(null));
  const dir = [r.direccion?.complemento, ubicacion].filter(Boolean).join(', ');
  return seccion('Receptor', `<div class="grid grid-cols-2 gap-x-4">
    ${par('Nombre', vacio(r.nombre))}${documento}
    ${par('NRC', r.nrc ? escapar(nrcConGuion(r.nrc)) : '—')}${par('Actividad económica', vacio(r.descActividad))}
    ${par('Dirección', vacio(dir))}${par('Teléfono', vacio(r.telefono))}
    ${par('Correo', vacio(r.correo))}</div>`);
}

function htmlRelacionados(rel) {
  const lista = rel ?? [];
  const cuerpo = lista.length
    ? lista.map((d) => `<p>Tipo: <b class="font-semibold">${escapar(NOMBRE_DTE[d.tipoDocumento] ?? d.tipoDocumento)}</b> · N.º: <b class="font-mono font-normal">${escapar(d.numeroDocumento)}</b> · Fecha: <b class="font-semibold">${escapar(fechaDMY(d.fechaEmision))}</b></p>`).join('')
    : '<p>-</p>';
  return seccion('Documentos relacionados', cuerpo);
}

function htmlCuerpo(items, unidades) {
  const filas = items.map((i) => `<tr>
    <td class="text-center">${i.numItem}</td><td class="text-right">${escapar(String(i.cantidad))}</td><td>${escapar(unidades[i.uniMedida] ?? '—')}</td>
    <td>${vacio(i.codigo)}</td><td class="!text-left">${escapar(i.descripcion)}</td><td>${monto(i.precioUni)}</td><td>${monto(i.montoDescu)}</td>
    <td>${monto(i.noGravado)}</td><td>${monto(i.ventaNoSuj)}</td><td>${monto(i.ventaExenta)}</td><td>${monto(i.ventaGravada)}</td></tr>`).join('');
  const cab = ['N.º', 'Cant.', 'Unidad', 'Código', 'Descripción', 'Precio unitario', 'Desc. por ítem', 'Otros montos no afectos', 'Ventas no sujetas', 'Ventas exentas', 'Ventas gravadas'];
  return `<table class="dte-tabla"><thead><tr>${cab.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${filas}</tbody></table>`;
}

function htmlResumen(res, tipoDte, json) {
  const fila = (t, n, fuerte = false) => `<tr${fuerte ? ' class="font-semibold"' : ''}><td>${t}</td><td>${monto(n ?? 0)}</td></tr>`;
  const tributos = (res.tributos ?? []).map((t) => fila(escapar(t.descripcion), t.valor)).join('');
  const lineas = [
    fila('Suma de ventas', res.subTotalVentas),
    tipoDte === '05' ? '' : fila('Descuento ventas no sujetas', res.descuNoSuj) + fila('Descuento ventas exentas', res.descuExenta) + fila('Descuento ventas gravadas', res.descuGravada),
    fila('Total descuentos', res.totalDescu),
    tipoDte === '01' ? '' : `${tributos}${tipoDte === '05' ? '' : fila('Sub-total', res.subTotal)}`,
    tipoDte === '01' ? '' : fila('IVA percibido', res.ivaPerci),
    fila('IVA retenido', res.ivaRete),
    fila('Monto total de la operación', res.montoTotalOperacion),
    fila('Total otros montos no afectos', res.totalNoGravado),
    tipoDte === '01' ? fila('IVA incluido', res.totalIva) : '',
    fila('Total a pagar', res.totalPagar, true),
  ].join('');
  return `<div class="mt-2 grid grid-cols-[1fr_72mm] gap-4">
    <div>${par('Valor en letras', vacio(res.totalLetras))}${par('Condición de la operación', escapar(CONDICION[res.condicionOperacion] ?? '—'))}
      ${par('Observaciones', vacio(res.observaciones))}</div>
    <table class="dte-resumen"><tbody>${lineas}</tbody></table></div>`;
}

function htmlHoja(d, unidades) {
  const j = d.json;
  const id = j.identificacion;
  const url = urlConsulta({ ambiente: id.ambiente, codigoGeneracion: id.codigoGeneracion, fecEmi: id.fecEmi });
  const contingencia = d.estado === 'CONTINGENCIA' || id.tipoOperacion === 2;
  const sello = contingencia && !d.selloRecibido ? 'Pendiente: se asigna cuando Hacienda reciba el documento' : escapar(d.selloRecibido ?? '—');
  return `<article class="dte-hoja">
    ${id.ambiente === '00' ? '<p class="mb-2 border border-estado-aviso bg-estado-aviso-fondo py-1 text-center text-xs font-semibold text-estado-aviso">Documento de prueba: carece de valor legal</p>' : ''}
    <header class="flex items-start gap-3 border-b border-borde-fuerte pb-2">
      <div class="min-w-0 flex-1">
        <h1 class="text-base leading-tight">DOCUMENTO TRIBUTARIO ELECTRÓNICO</h1>
        <p class="text-sm font-semibold">${escapar((NOMBRE_DTE[id.tipoDte] ?? '').toUpperCase())}</p>
        <div class="mt-1 text-xs">
          ${par('Código de generación', `<span class="font-mono font-normal">${escapar(id.codigoGeneracion)}</span>`)}
          ${par('Número de control', `<span class="font-mono font-normal">${escapar(id.numeroControl)}</span>`)}
          ${par('Sello de recepción', `<span class="font-mono font-normal">${sello}</span>`)}
          <div class="grid grid-cols-2 gap-x-4">
            ${par('Modelo de facturación', id.tipoModelo === 2 ? 'Diferido' : 'Previo')}${par('Tipo de transmisión', contingencia ? 'Contingencia' : 'Normal')}
            ${par('Fecha y hora de generación', `${escapar(fechaDMY(id.fecEmi))} ${escapar(id.horEmi)}`)}${par('Versión', escapar(id.version))}
          </div>
        </div>
      </div>
      <a href="${escapar(url)}" target="_blank" rel="noopener" class="block size-[32mm] shrink-0" aria-label="Consultar en Hacienda">${qrSvg(url)}</a>
    </header>
    ${htmlEmisor(j.emisor, d.ubicacion?.emisor)}
    ${htmlReceptor(j.receptor, d.ubicacion?.receptor, id.tipoDte)}
    ${seccion('Venta por cuenta de terceros', '<p>-</p>')}
    ${htmlRelacionados(j.documentoRelacionado)}
    ${seccion('Otros documentos asociados', '<p>-</p>')}
    <div class="mt-2">${htmlCuerpo(j.cuerpoDocumento ?? [], unidades)}</div>
    ${htmlResumen(j.resumen, id.tipoDte, j)}
  </article>`;
}

/**
 * Ticket de 72 mm para la ticketera (el salón no tiene impresora carta, 2 dic). Los mismos datos que la hoja carta,
 * uno debajo del otro; en las líneas solo lo que el salón usa (cantidad, precio, descuento y monto).
 */
function htmlTicket(d) {
  const j = d.json;
  const id = j.identificacion;
  const e = j.emisor;
  const r = j.receptor ?? {};
  const res = j.resumen;
  const url = urlConsulta({ ambiente: id.ambiente, codigoGeneracion: id.codigoGeneracion, fecEmi: id.fecEmi });
  const contingencia = d.estado === 'CONTINGENCIA' || id.tipoOperacion === 2;
  const linea = '<hr class="linea">';
  const dato = (rotulo, valor) => `<p>${rotulo}: ${valor}</p>`;
  const fila = (t, n, fuerte = false) => `<p class="fila${fuerte ? ' text-[13px] font-bold' : ''}"><span>${t}</span><span>${monto(n ?? 0)}</span></p>`;
  const siHay = (t, n) => (Number(n) ? fila(t, n) : '');
  const doc = documentoReceptor(r);
  const documento = doc ? dato(escapar(doc.etiqueta), escapar(doc.numero)) : '';
  const items = (j.cuerpoDocumento ?? []).map((i) => {
    const total = Number(i.ventaGravada) + Number(i.ventaExenta) + Number(i.ventaNoSuj) + Number(i.noGravado);
    return `<div class="mt-1"><p>${escapar(i.descripcion)}</p>
      <p class="fila"><span>${escapar(String(i.cantidad))} × ${monto(i.precioUni)}${Number(i.montoDescu) ? ` − desc. ${monto(i.montoDescu)}` : ''}</span><span>${monto(total)}</span></p></div>`;
  }).join('');
  const tributos = id.tipoDte === '01' ? '' : (res.tributos ?? []).map((t) => fila(escapar(t.descripcion), t.valor)).join('');
  return `<article class="dte-ticket">
    ${id.ambiente === '00' ? '<p class="mb-1 border border-black py-0.5 text-center font-bold">DOCUMENTO DE PRUEBA<br>CARECE DE VALOR LEGAL</p>' : ''}
    <div class="text-center">
      <img src="img/isotipo-ticket.svg" alt="" width="53" height="51" class="mx-auto my-1"><!-- 14 mm; el tamaño va en el HTML para no depender de que el CSS esté al día -->
      <p class="text-[13px] font-bold">${vacio(e.nombreComercial ?? e.nombre)}</p>
      ${e.nombreComercial ? `<p>${vacio(e.nombre)}</p>` : ''}
      <p>NIT ${e.nit ? escapar(nitConGuiones(e.nit)) : '—'} · NRC ${e.nrc ? escapar(nrcConGuion(e.nrc)) : '—'}</p>
      <p>${vacio(e.descActividad)}</p>
      <p>${vacio([e.direccion?.complemento, d.ubicacion?.emisor].filter(Boolean).join(', '))}</p>
      <p>Tel. ${vacio(e.telefono)} · ${vacio(e.correo)}</p>
    </div>
    ${linea}
    <div class="text-center font-bold"><p>DOCUMENTO TRIBUTARIO ELECTRÓNICO</p><p>${escapar((NOMBRE_DTE[id.tipoDte] ?? '').toUpperCase())}</p></div>
    ${dato('Código de generación', `<span class="mono">${escapar(id.codigoGeneracion)}</span>`)}
    ${dato('Número de control', `<span class="mono">${escapar(id.numeroControl)}</span>`)}
    ${dato('Sello de recepción', `<span class="mono">${contingencia && !d.selloRecibido ? 'Pendiente: se asigna cuando Hacienda reciba el documento' : escapar(d.selloRecibido ?? '—')}</span>`)}
    ${dato('Fecha y hora', `${escapar(fechaDMY(id.fecEmi))} ${escapar(id.horEmi)}`)}
    <p>Modelo ${id.tipoModelo === 2 ? 'diferido' : 'previo'} · Transmisión ${contingencia ? 'en contingencia' : 'normal'} · Versión ${escapar(id.version)}</p>
    ${linea}
    ${dato('Cliente', vacio(r.nombre ?? 'Consumidor final'))}
    ${documento}
    ${r.nrc ? dato('NRC', escapar(nrcConGuion(r.nrc))) : ''}
    ${r.descActividad ? dato('Actividad', escapar(r.descActividad)) : ''}
    ${r.direccion?.complemento ? dato('Dirección', escapar([r.direccion.complemento, d.ubicacion?.receptor].filter(Boolean).join(', '))) : ''}
    ${(j.documentoRelacionado ?? []).map((x) => dato('Corrige', `${escapar(NOMBRE_DTE[x.tipoDocumento] ?? x.tipoDocumento)} <span class="mono">${escapar(x.numeroDocumento)}</span> del ${escapar(fechaDMY(x.fechaEmision))}`)).join('')}
    ${linea}
    ${items}
    ${linea}
    ${fila('Suma de ventas', res.subTotalVentas)}
    ${siHay('Descuentos', res.totalDescu)}
    ${tributos}
    ${siHay('IVA percibido', res.ivaPerci)}
    ${siHay('IVA retenido', res.ivaRete)}
    ${siHay('Otros montos no afectos', res.totalNoGravado)}
    ${fila('TOTAL A PAGAR', res.totalPagar, true)}
    ${id.tipoDte === '01' ? fila('IVA incluido', res.totalIva) : ''}
    <p class="mt-1">${vacio(res.totalLetras)}</p>
    ${dato('Condición', escapar(CONDICION[res.condicionOperacion] ?? '—'))}
    ${res.observaciones ? dato('Observaciones', escapar(res.observaciones)) : ''}
    ${linea}
    <div class="mx-auto my-2 size-[30mm]">${qrSvg(url)}</div>
    <p class="text-center">Consulte este documento en Hacienda con el código QR</p>
  </article>`;
}

/**
 * La página del ticket mide lo mismo que el ticket: 80 mm de ancho y su largo, para que la ticketera
 * no deje un tramo en blanco ni encoja la hoja. Por CSSOM (la CSP no deja meter <style>).
 */
let reglaTicket = null;
function largoDelTicket() {
  const ticket = document.querySelector('.dte-ticket');
  const hoja = [...document.styleSheets].find((h) => h.href?.includes('styles.css'));
  if (!ticket || !hoja) return;
  const mm = Math.ceil(ticket.getBoundingClientRect().height * 25.4 / 96) + 8; // + 8 mm para que el corte no toque el texto
  if (reglaTicket !== null) hoja.deleteRule(reglaTicket);
  reglaTicket = hoja.insertRule(`@page ticket { size: 80mm ${mm}mm; margin: 0; }`, hoja.cssRules.length);
}

async function iniciar() {
  const params = new URLSearchParams(location.search);
  const id = params.get('id') ?? '';
  const carta = params.get('formato') === 'carta'; // el ticket es lo normal: el salón solo tiene ticketera
  const volver = `facturacion.html?id=${encodeURIComponent(id)}`;
  const otro = `dte-imprimir.html?id=${encodeURIComponent(id)}${carta ? '' : '&formato=carta'}`;
  $('barra').innerHTML = `<a href="${volver}" class="btn btn-secundario">${icono('izquierda')}Volver</a>
    <button type="button" id="imprimir" class="btn btn-primario">${icono('imprimir')}Imprimir ${carta ? 'hoja carta' : 'ticket'}</button>
    <a href="${otro}" class="text-sm font-semibold underline underline-offset-2">${carta ? 'Ver como ticket' : 'Ver en hoja carta'}</a>`;
  $('imprimir').addEventListener('click', () => window.print());
  $('imprimir').disabled = true;
  try {
    const [d, unidades] = await Promise.all([obtenerDte(id), listarUnidadesMedida()]);
    if (d.estado !== 'PROCESADO' && d.estado !== 'CONTINGENCIA') {
      aviso('info', 'aviso-info', `<b class="block font-semibold">Este documento no se imprime</b>Está en estado «${escapar(ESTADO_DTE[d.estado] ?? d.estado)}».`);
      return;
    }
    $('hojas').innerHTML = carta ? htmlHoja(d, Object.fromEntries(unidades.map((u) => [u.codUnidadMedida, u.nombre]))) : htmlTicket(d);
    if (!carta) {
      requestAnimationFrame(largoDelTicket);
      window.addEventListener('beforeprint', largoDelTicket);
    }
    $('imprimir').disabled = false;
  } catch (error) {
    aviso('alerta', 'aviso-error', escapar(error.message));
  }
}

if (sesion) iniciar();
