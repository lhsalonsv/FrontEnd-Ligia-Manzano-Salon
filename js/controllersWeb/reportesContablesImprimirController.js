/**
 * reportesContablesImprimirController.js — Ligia Manzano Salón
 * Reportes contables en hojas carta. Los libros legales van en vertical y foliados (formatos del auditor, 15 dic): el Libro Diario Mayor, con la firma
 * del contador (art. 139 del Código Tributario), y el de Estados Financieros (Balance General y Estado de Resultados), con las de FIRMAS_ESTADOS.
 * El Libro diario, el Libro mayor y el Balance de comprobación son de consulta: horizontales y sin folio. Los modelos son los mismos de la pantalla (js/utils/reportesContables.js).
 *
 * URL: reportes-contables-imprimir.html?pestana=diarioMayor|diario|mayor|comprobacion|balance|resultados + los filtros de la pantalla (desde, hasta, tipo,
 * cuenta, formato, anio, mes, nivel, ocultar=1). Se abre desde reportes-contables.html ("Imprimir").
 */
import { exigirSesion } from '../utils/session.js';
import { icono } from '../utils/icons.js';
import { escapar, fechaIso, MESES } from '../utils/formato.js';
import { CLAVE_CONTADOR, CLAVE_AUDITOR, FILAS_VERTICAL, LIBROS_FOLIADOS, claveFolio, sobreFoliadas, textoSiguiente, repartir, htmlHoja, montarBarra, pieFirma, pieFirmas, folioGuardado, leerLocal, guardarLocal, fechaDMY, montoHoja } from '../utils/hojas.js';
import { ultimoDia, modeloDiario, modeloMayor, modeloDiarioMayor, modeloComprobacion, modeloBalanceGeneral, modeloResultados } from '../utils/reportesContables.js';
import { obtenerSaldos, obtenerMayor, obtenerDiario } from '../services/contabilidadService.js';

// Firmas de los estados financieros (Código de Comercio arts. 283, 286 y 441): los certifica el contador público y los dictamina el auditor externo
// (confirmado el 25 de noviembre). `campo`: el nombre sale de ese campo de la barra; no hay contador ni auditor fijos (auditor, 27 nov).
const FIRMAS_ESTADOS = [{ rotulo: 'Representante legal' }, { rotulo: 'Contador', campo: 'contador' }, { rotulo: 'Auditor externo', campo: 'auditor' }];

const sesion = exigirSesion();
const $ = (id) => document.getElementById(id);
const ROLES = ['ADMINISTRADOR', 'CONTADOR', 'AUDITOR'];

/** El subtítulo le quita una fila a la hoja (15 de 16). En la última hoja van además los totales y las firmas (3 filas). */
const FILAS_POR_HOJA = 15;
const RESERVA = 3;
const SUBTITULO_ESTADOS = 'Expresado en dólares de los Estados Unidos de América (US$)';

const q = new URLSearchParams(location.search);
const hoy = fechaIso();
const anio = Number(q.get('anio')) || Number(hoy.slice(0, 4));
const mes = Number(q.get('mes')) >= 1 && Number(q.get('mes')) <= 12 ? Number(q.get('mes')) : Number(hoy.slice(5, 7));
const desde = q.get('desde') || `${hoy.slice(0, 7)}-01`;
const hasta = q.get('hasta') || ultimoDia(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)));
const finMes = ultimoDia(anio, mes);
const nivel = (porDefecto) => (q.has('nivel') && Number.isInteger(Number(q.get('nivel'))) ? Math.min(6, Math.max(0, Number(q.get('nivel')))) : porDefecto);

// `foliado`: el libro de LIBROS_FOLIADOS al que pertenece. `firma`: firma del contador en vez de las de los estados.
const REPORTES = {
  diarioMayor: {
    titulo: 'Libro Diario Mayor', foliado: 'diarioMayor', firma: true, grilla: '17mm 19mm 20mm 1fr 21mm 21mm 22mm', derecha: `Mes: ${MESES[mes - 1]} de ${anio}`,
    cargar: async () => {
      const [s, d] = await Promise.all([obtenerSaldos({ anio, mes, nivel: 6 }), obtenerDiario({ desde: `${finMes.slice(0, 8)}01`, hasta: finMes })]);
      return { emisor: d.emisor, modelo: modeloDiarioMayor(s.filas, d), subtitulo: SUBTITULO_ESTADOS };
    },
  },
  diario: {
    titulo: 'Libro diario', firma: true, grilla: '30mm 1fr 1.4fr 28mm 28mm', derecha: `Del ${fechaDMY(desde)} al ${fechaDMY(hasta)}`,
    cargar: async () => { const d = await obtenerDiario({ desde, hasta, tipo: q.get('tipo') ?? '' }); return { emisor: d.emisor, modelo: modeloDiario(d), subtitulo: q.get('tipo') ? `Partidas de tipo ${q.get('tipo')}` : 'Todas las partidas aplicadas' }; },
  },
  mayor: {
    titulo: 'Libro mayor', firma: true, grilla: '20mm 26mm 28mm 1fr 26mm 26mm 28mm', derecha: `Del ${fechaDMY(desde)} al ${fechaDMY(hasta)}`,
    cargar: async () => {
      const d = await obtenerMayor({ cuenta: q.get('cuenta') ?? '', desde, hasta });
      const formato = q.get('formato') === 'dia' ? 'dia' : 'partida';
      return { emisor: d.emisor, modelo: modeloMayor(d, formato), subtitulo: `Cuenta ${d.cuenta.codigo} — ${d.cuenta.nombre} · ${formato === 'dia' ? 'por día' : 'por partida'}` };
    },
  },
  comprobacion: {
    titulo: 'Balance de comprobación', grilla: '30mm 1fr 28mm 28mm 28mm 28mm', derecha: `Mes: ${MESES[mes - 1]} de ${anio}`,
    cargar: async () => {
      const d = await obtenerSaldos({ anio, mes, nivel: nivel(6) });
      const ocultar = q.get('ocultar') === '1';
      return { emisor: d.emisor, modelo: modeloComprobacion(d.filas, { ocultar }), subtitulo: `${SUBTITULO_ESTADOS} · Nivel ${nivel(6)}${ocultar ? ' · sin cuentas sin saldo ni movimiento' : ''}` };
    },
  },
  balance: {
    titulo: 'Balance General', foliado: 'estados', grilla: '34mm 1fr 36mm', derecha: `Al ${fechaDMY(finMes)}`,
    cargar: async () => { const d = await obtenerSaldos({ anio, mes, nivel: nivel(3) }); return { emisor: d.emisor, modelo: modeloBalanceGeneral(d.filas), subtitulo: SUBTITULO_ESTADOS }; },
  },
  resultados: {
    titulo: 'Estado de Resultados', foliado: 'estados', grilla: '34mm 1fr 36mm', derecha: `Del ${fechaDMY(`${anio}-01-01`)} al ${fechaDMY(finMes)}`,
    cargar: async () => { const d = await obtenerSaldos({ anio, mes, nivel: nivel(3) }); return { emisor: d.emisor, modelo: modeloResultados(d.filas), subtitulo: SUBTITULO_ESTADOS }; },
  },
};

const reporte = REPORTES[q.get('pestana')];
const vertical = Boolean(LIBROS_FOLIADOS[reporte?.foliado]?.vertical);
const estado = { datos: null, folio: 2, contador: '' };

// --- Hojas -------------------------------------------------------------------

/** Una celda de la hoja: dinero con 2 decimales (negativos con signo), vacío si es null; las filas de grupo, encabezado y total, en negrita. */
function celda(fila, i, columna) {
  const v = fila.v[i];
  if (v == null || v === '') return '';
  const texto = typeof v === 'number' ? montoHoja(v) : escapar(typeof v === 'object' ? v.t : v);
  const interior = columna.sangria ? `<span class="block" data-estilo="padding-left:${(fila.nivel ?? 0) * 3}mm">${texto}</span>`
    : columna.dosLineas ? `<span class="line-clamp-2 whitespace-normal leading-tight">${texto}</span>` : texto;
  return fila.tipo === 'normal' ? interior : `<b class="font-semibold">${interior}</b>`;
}

function hojas() {
  const { emisor, modelo, subtitulo } = estado.datos;
  const columnas = modelo.columnas.map((c, i) => ({ h: c.h, num: c.num, c: (fila) => celda(fila, i, c) }));
  const grupos = repartir(modelo.filas, RESERVA, (vertical ? FILAS_VERTICAL - 1 : FILAS_POR_HOJA) - (estado.sobre ? 1 : 0));
  const totales = modelo.totales?.map((v) => (v == null ? '' : typeof v === 'number' ? montoHoja(v) : escapar(v)));
  const firmas = reporte.firma ? pieFirma(estado.contador)
    : pieFirmas(FIRMAS_ESTADOS.map((f) => ({ rotulo: f.rotulo, nombre: f.campo ? estado[f.campo] : '' })), vertical ? 'w-52' : 'w-64');
  return grupos.map((filas, i) => {
    const ultima = i === grupos.length - 1;
    return htmlHoja({
      emisor, titulo: reporte.titulo, derecha: reporte.derecha, folio: reporte.foliado ? estado.folio + i : undefined, sobre: estado.sobre, vertical, subtitulo: escapar(subtitulo),
      grilla: reporte.grilla, columnas, filas, totales: ultima && totales ? totales : null, pie: ultima ? firmas : '',
    });
  });
}

function pintar() {
  if (!estado.datos) return;
  const paginas = hojas();
  $('hojas').innerHTML = paginas.join('');
  $('siguiente').textContent = reporte.foliado ? textoSiguiente(estado, paginas.length) : '';
}

const aviso = (icon, clase, html) => { $('hojas').innerHTML = `<div class="aviso ${clase} mx-auto max-w-xl">${icono(icon)}<p>${html}</p></div>`; };

async function iniciar() {
  estado.contador = leerLocal(CLAVE_CONTADOR) ?? '';
  if (reporte?.foliado) Object.assign(estado, { folio: folioGuardado(claveFolio(reporte.foliado), 2), sobre: sobreFoliadas() });
  if (!reporte?.firma) estado.auditor = leerLocal(CLAVE_AUDITOR) ?? ''; // los estados financieros llevan además la firma del auditor externo
  montarBarra($('barra'), {
    volverHref: `reportes-contables.html${location.search}`, volverTexto: 'Reportes', estado, alCambiar: pintar, libro: reporte?.foliado,
    alImprimir: () => {
      guardarLocal(CLAVE_CONTADOR, estado.contador);
      if (estado.auditor !== undefined) guardarLocal(CLAVE_AUDITOR, estado.auditor);
      if (reporte?.foliado) guardarLocal(claveFolio(reporte.foliado), String(estado.folio + hojas().length)); // último folio usado + 1
    },
  });
  if (!reporte?.foliado) $('folio').closest('label').remove(); // los de consulta no se folian
  if (!reporte) { aviso('alerta', 'aviso-error', 'Falta el reporte: ábralo desde Contabilidad → Reportes.'); return; }
  try {
    estado.datos = await reporte.cargar();
    pintar();
  } catch (error) {
    aviso('alerta', 'aviso-error', escapar(error.message));
  }
}

if (sesion && !ROLES.includes(sesion.usuario.rol)) {
  $('barra').remove();
  aviso('candado', 'aviso-info', '<b class="block font-semibold">La contabilidad es de la administradora, la contadora y el auditor.</b>Si necesita un dato, pídaselo a la administradora.');
} else if (sesion) {
  iniciar();
}
