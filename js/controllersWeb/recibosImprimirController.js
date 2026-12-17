/**
 * recibosImprimirController.js — Ligia Manzano Salón
 * Recibos de pago en hoja carta: una hoja por persona con dos copias, la del salón (firmada) y la de la empleada.
 * De la planilla de una quincena, del aguinaldo o de la Quincena 25.
 *
 * URL: recibos-imprimir.html?vista=planilla&inicio=2026-12-01  ·  ?vista=AGUINALDO&anio=2026. Se abre desde comisiones.html.
 */
import { PLANILLA_LISTA } from '../config.js';
import { exigirSesion } from '../utils/session.js';
import { icono } from '../utils/icons.js';
import { escapar, nitConGuiones, nrcConGuion, plural, MESES } from '../utils/formato.js';
import { AVISO_SIN_EMISOR, fechaDMY, montoHoja } from '../utils/hojas.js';
import { obtenerQuincena, obtenerPrestacion } from '../services/planillaService.js';

const sesion = exigirSesion();
const $ = (id) => document.getElementById(id);
const ROLES = ['ADMINISTRADOR', 'CONTADOR', 'AUDITOR'];
const params = new URLSearchParams(location.search);
const vista = params.get('vista');

const fila = (texto, valor, clase = '') => `<tr class="${clase}"><td>${texto}</td><td>${valor === '' ? '' : `$ ${montoHoja(valor)}`}</td></tr>`;
const FUERTE = 'font-semibold';

/** Una copia (media hoja). `filas`: HTML de la tabla; `leyenda`: qué se recibe. */
function htmlCopia({ emisor, copia, titulo, periodo, e, filas, leyenda, borrador }) {
  return `<div class="flex min-h-0 flex-1 flex-col ${copia === 'Copia de la empleada' ? 'border-t border-dashed border-borde-fuerte pt-6' : 'pb-4'}">
    <header class="flex items-start justify-between gap-4">
      <p>${emisor ? `<b class="block font-semibold">${escapar(emisor.nombre)}</b>NIT ${escapar(nitConGuiones(emisor.nit))} · NRC ${escapar(nrcConGuion(emisor.nrc))}` : AVISO_SIN_EMISOR}</p>
      <p class="text-right"><b class="block text-base font-semibold">${titulo}</b>${periodo}</p>
    </header>
    <p class="mt-3 flex justify-between gap-4"><span><b class="font-semibold">${escapar(e.nombre)}</b> · ${escapar(e.puesto)}</span><span class="text-texto-secundario">${copia}</span></p>
    <table class="hoja-resumen mt-2 w-full"><tbody>${filas}</tbody></table>
    ${e.ajuste?.motivo ? `<p class="mt-2">Ajuste: ${escapar(e.ajuste.motivo)}</p>` : ''}
    <p class="mt-3">${borrador ? '<b class="font-semibold text-estado-error">BORRADOR: la quincena no está cerrada.</b>' : leyenda}</p>
    <div class="mt-auto grid grid-cols-2 gap-10"><p class="text-center"><span class="block border-b border-texto-principal pt-8"></span>Firma de la empleada</p><p class="text-center"><span class="block border-b border-texto-principal pt-8"></span>Fecha</p></div>
  </div>`;
}

const htmlRecibo = (datos) => `<section class="hoja hoja-vertical">${['Copia del salón', 'Copia de la empleada'].map((copia) => htmlCopia({ ...datos, copia })).join('')}</section>`;

const recibosPlanilla = (d) => d.empleados.map((e) => htmlRecibo({
  emisor: d.emisor, e, titulo: 'Recibo de pago', borrador: d.estado !== 'CERRADA',
  periodo: `Del ${Number(d.inicio.slice(8))} al ${Number(d.fin.slice(8))} de ${MESES[Number(d.inicio.slice(5, 7)) - 1]} de ${d.inicio.slice(0, 4)}`,
  filas: [
    fila(`Salario (${plural(e.diasTrabajados, 'día', 'días')})`, e.salario), e.vacacion ? fila('Recargo por vacación (30 %)', e.vacacion) : '', fila('Comisiones', e.comisiones), fila('Total devengado', e.devengado, FUERTE),
    fila('ISSS', e.isss), fila(`AFP${e.afpAdministradora ? ` ${e.afpAdministradora === 'CRECER' ? 'Crecer' : 'Confía'}` : ''}`, e.afp), fila('Impuesto sobre la renta', e.renta), e.otrosDescuentos ? fila('Otros descuentos', e.otrosDescuentos) : '',
    fila('Líquido recibido', e.liquido, FUERTE),
  ].join(''),
  leyenda: 'Recibí del salón la cantidad detallada, en pago de la quincena indicada.',
})).join('');

function recibosPrestacion(d) {
  const aguinaldo = d.tipo === 'AGUINALDO';
  return d.empleados.filter((e) => e.aplica).map((e) => htmlRecibo({
    emisor: d.emisor, e, titulo: aguinaldo ? `Aguinaldo ${d.anio}` : `Quincena 25 · enero de ${d.anio}`, borrador: false,
    periodo: e.fechaPago ? `Pagado el ${fechaDMY(e.fechaPago)}` : `Se paga del ${fechaDMY(d.pagoDesde)} al ${fechaDMY(d.pagoHasta)}`,
    filas: [
      `<tr><td>Fecha de ingreso</td><td>${fechaDMY(e.fechaIngreso)}</td></tr>`, fila('Salario mensual', e.sueldoBaseMensual),
      `<tr><td>${aguinaldo ? 'Días de salario' : e.completo ? 'Año completo' : 'Días del año trabajados'}</td><td>${aguinaldo ? e.factor : e.completo ? '50 %' : e.diasComputados}</td></tr>`,
      fila('Cantidad recibida', e.monto, FUERTE),
    ].join(''),
    leyenda: `Recibí del salón la cantidad detallada en concepto de ${aguinaldo ? 'aguinaldo' : 'Quincena 25'}, sin descuentos de ISSS, AFP ni renta.`,
  })).join('');
}

const aviso = (icon, clase, html) => { $('hojas').innerHTML = `<div class="aviso ${clase} mx-auto max-w-xl">${icono(icon)}<p>${html}</p></div>`; };

async function iniciar() {
  $('barra').innerHTML = `
    <a href="comisiones.html?${escapar(params.toString())}" class="btn btn-secundario">${icono('izquierda')}Comisiones y planilla</a>
    <button type="button" id="imprimir" class="btn btn-primario" disabled>${icono('imprimir')}Imprimir</button>`;
  $('imprimir').addEventListener('click', () => window.print());
  try {
    const esPlanilla = vista === 'planilla';
    const d = esPlanilla ? await obtenerQuincena(params.get('inicio') ?? '') : await obtenerPrestacion(vista === 'QUINCENA_25' ? vista : 'AGUINALDO', Number(params.get('anio')));
    $('hojas').innerHTML = esPlanilla ? recibosPlanilla(d) : recibosPrestacion(d);
    if ($('hojas').childElementCount) $('imprimir').disabled = false;
    else aviso('info', 'aviso-info', 'No hay recibos para imprimir.');
  } catch (error) {
    aviso('alerta', 'aviso-error', escapar(error.message));
  }
}

if (sesion && !ROLES.includes(sesion.usuario.rol)) {
  $('barra').remove();
  aviso('candado', 'aviso-info', '<b class="block font-semibold">La planilla es de la administradora, la contadora y el auditor.</b>Si necesita un dato, pídaselo a la administradora.');
} else if (sesion && !PLANILLA_LISTA) {
  $('barra').remove();
  aviso('info', 'aviso-info', 'Comisiones y planilla está en construcción.');
} else if (sesion) {
  iniciar();
}
