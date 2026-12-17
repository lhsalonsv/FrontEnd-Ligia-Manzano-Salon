/**
 * xlsx.js — Ligia Manzano Salón
 * Arma un archivo de Excel (.xlsx) con una hoja, sin librerías: un .xlsx es un ZIP con unos XML.
 * Se usa en vez de CSV porque Excel separa un CSV según la configuración regional de Windows
 * (coma o punto y coma) y, si no coincide, pone todo en una columna. Prueba: npm test
 *
 * El diseño de todos los Excel del sistema sale de aquí: título y negocio arriba, una tabla de Excel con cabecera oscura y filtro, totales
 * resaltados, negativos en rojo, fechas de verdad y la hoja lista para imprimir a lo ancho. El ZIP va sin comprimir
 * ("stored"); para unos cientos de filas pesa poco.
 * La cabecera no se fija con paneles (Excel les dibuja una línea que cruza toda la ventana): al bajar en una tabla, Excel pone
 * los encabezados en lugar de las letras de las columnas.
 */

const codificar = (texto) => new TextEncoder().encode(texto);

/** Texto seguro dentro de XML (sin caracteres de control, que Excel rechaza). */
const xml = (t) => String(t ?? '')
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
  .replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);

/** 0 → 'A', 25 → 'Z', 26 → 'AA' */
export function letraColumna(i) {
  let letras = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) letras = String.fromCharCode(65 + ((n - 1) % 26)) + letras;
  return letras;
}

// --- Estilos (colores de css/input.css) ---------------------------------------

const TIPOS = ['normal', 'enc', 'grupo', 'total'];
const FORMATOS = ['texto', 'monto', 'entero', 'fecha'];
/** Posición de cada estilo en cellXfs: 0 es el de Excel, después cada tipo de fila con cada formato y al final los sueltos. */
const estiloDe = (tipo, formato) => 1 + TIPOS.indexOf(tipo) * FORMATOS.length + FORMATOS.indexOf(formato);
const [CABECERA, CABECERA_NUM, TITULO, SUBTITULO, SECCION] = [17, 18, 19, 20, 21];
/** Texto que cabe en un renglón, sin «Ajustar texto»: con esa opción Excel, al imprimir muy reducido, recorta la p y la j por abajo. */
const corto = (tipo) => 22 + TIPOS.indexOf(tipo);

function estilosXml() {
  const fuente = (tam, color, negrita) => `<font>${negrita ? '<b/>' : ''}<sz val="${tam}"/><color rgb="FF${color}"/><name val="Calibri"/><family val="2"/></font>`;
  const relleno = (color) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${color}"/><bgColor indexed="64"/></patternFill></fill>`;
  const lado = (nombre, estilo, color) => (estilo ? `<${nombre} style="${estilo}"><color rgb="FF${color}"/></${nombre}>` : `<${nombre}/>`);
  const borde = (lados = [], arriba = lados) => `<border>${lado('left', ...lados)}${lado('right', ...lados)}${lado('top', ...arriba)}${lado('bottom', ...lados)}<diagonal/></border>`;
  const LINEA = ['thin', 'DDD6D8'];
  const xf = (num, fuenteId, rellenoId, bordeId, horizontal, ajustar = true, sangria = 1) => `<xf numFmtId="${num}" fontId="${fuenteId}" fillId="${rellenoId}" borderId="${bordeId}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1">`
    + `<alignment${horizontal ? ` horizontal="${horizontal}" indent="${sangria}"` : ''} vertical="center"${ajustar ? ' wrapText="1"' : ''}/></xf>`;
  const [NORMAL, NEGRITA, BLANCA, GRANDE, GRIS, MEDIANA] = [0, 1, 2, 3, 4, 5];
  const aspecto = { normal: [NORMAL, 0, 1], enc: [NEGRITA, 3, 1], grupo: [NEGRITA, 0, 1], total: [NEGRITA, 4, 2] };
  const numero = { texto: [0, 'left'], monto: [164, 'right', 2], entero: [165, 'right', 2], fecha: [166, 'left'] }; // sangría 2: deja lugar al botón del filtro en el encabezado
  const celdas = TIPOS.flatMap((tipo) => FORMATOS.map((f) => xf(numero[f][0], ...aspecto[tipo], numero[f][1], f === 'texto' && tipo !== 'total', numero[f][2]))); // el rótulo de un total sigue en la celda de al lado
  const xfs = ['<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>', ...celdas,
    xf(0, BLANCA, 2, 3, 'left'), xf(0, BLANCA, 2, 3, 'right', true, 2), xf(0, GRANDE, 0, 0, 'left', false, 0), xf(0, GRIS, 0, 0, 'left', false, 0), xf(0, MEDIANA, 0, 0, 'left', false, 0),
    ...TIPOS.map((tipo) => xf(0, ...aspecto[tipo], 'left', false))];
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<numFmts count="3"><numFmt numFmtId="164" formatCode="#,##0.00;[Red]\\-#,##0.00"/><numFmt numFmtId="165" formatCode="#,##0;[Red]\\-#,##0"/><numFmt numFmtId="166" formatCode="dd/mm/yyyy"/></numFmts>'
    + `<fonts count="6">${fuente(11, '211D1E')}${fuente(11, '211D1E', true)}${fuente(11, 'FFFFFF', true)}${fuente(16, '211D1E', true)}${fuente(10, '5E595A')}${fuente(12, '211D1E', true)}</fonts>`
    + `<fills count="5"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>${relleno('2A2E2E')}${relleno('F7F2F3')}${relleno('E8E3E4')}</fills>`
    + `<borders count="4">${borde()}${borde(LINEA)}${borde(LINEA, ['thin', '211D1E'])}${borde(['thin', '2A2E2E'])}</borders>`
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs></styleSheet>`;
}

// --- Hoja ---------------------------------------------------------------------

/** '2026-11-05' o '05/11/2026' → el número de día de Excel; cualquier otro texto → null. */
export function serieDeFecha(texto) {
  const partes = /^(\d{4})-(\d{2})-(\d{2})$/.exec(texto)?.slice(1) ?? /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(texto)?.slice(1).reverse();
  if (!partes) return null;
  const [a, m, d] = partes.map(Number);
  const f = new Date(Date.UTC(a, m - 1, d));
  return f.getUTCMonth() === m - 1 && f.getUTCDate() === d ? f / 864e5 + 25569 : null; // 25569: días de 1899-12-30 a 1970-01-01
}

/** Una celda. Los números van como número y las fechas como fecha (Excel los suma, ordena y filtra); lo demás como texto. */
function celda(valor, ref, estilo) {
  if (typeof valor === 'number' && Number.isFinite(valor)) return `<c r="${ref}" s="${estilo(null)}"><v>${valor}</v></c>`;
  if (valor == null || valor === '') return `<c r="${ref}" s="${estilo('texto')}"/>`;
  const serie = serieDeFecha(valor);
  if (serie) return `<c r="${ref}" s="${estilo('fecha')}"><v>${serie}</v></c>`;
  return `<c r="${ref}" s="${estilo('texto')}" t="inlineStr"><is><t xml:space="preserve">${xml(valor)}</t></is></c>`;
}

/** Pone arriba el título y el subtítulo, y le da su tipo a cada fila. */
function armarFilas(filas, { titulo, subtitulo, totales }) {
  const tipadas = filas.map((f) => (Array.isArray(f) ? { tipo: f.length ? 'normal' : 'vacia', v: f } : f));
  if (!tipadas.some((f) => f.tipo === 'cabecera')) tipadas[0] = { ...tipadas[0], tipo: 'cabecera' };
  if (totales) tipadas[tipadas.length - 1] = { ...tipadas.at(-1), tipo: 'total' };
  const arriba = titulo ? [{ tipo: 'titulo', v: [titulo] }, ...subtitulo.filter(Boolean).map((s) => ({ tipo: 'subtitulo', v: [s] })), { tipo: 'vacia', v: [] }] : [];
  return [...arriba, ...tipadas];
}

function hojaXml(filas, { anchos, enteros }, { ancho, cabecera, tabla }) {
  // Un código sin espacios (sello, código de generación) que no cabe pasa a un segundo renglón que no se ve, y una fecha o un
  // monto salen como ####: la columna crece hasta lo más largo. 1.2 por las mayúsculas; lo que se suma es la sangría, que al
  // imprimir reducido pesa más, y en la cabecera el botón del filtro.
  const palabra = (t) => Math.max(...t.split(/\s+/).map((p) => p.length));
  const entero = (t) => t.length * 1.1 + 4; // todo el texto en un renglón
  const pide = ({ tipo, v }, c) => {
    if (typeof v[c] === 'number') return v[c].toLocaleString('en-US', { minimumFractionDigits: 2 }).length * 1.2 + 9;
    if (typeof v[c] !== 'string' || ['titulo', 'subtitulo', 'seccion', 'total'].includes(tipo)) return 0;
    if (tipo === 'cabecera') return palabra(v[c]) * 1.2 + 7;
    return Math.max(palabra(v[c]) * 1.2 + 4, entero(v[c]) <= anchos[c] + 10 ? entero(v[c]) : 0); // por poco no se parte en dos
  };
  const reales = anchos.map((a, i) => Math.ceil(Math.max(a + 2, ...filas.map((f) => pide(f, i)))));
  const columnas = reales.length ? `<cols>${reales.map((a, i) => `<col min="${i + 1}" max="${i + 1}" width="${a}" customWidth="1"/>`).join('')}</cols>` : '';
  // Alto de la cabecera a mano: al imprimir reducido, un encabezado que en pantalla cabe justo pasa a dos renglones y el segundo no se vería
  const renglones = (v) => Math.max(1, ...v.map((h, c) => (reales[c] ? Math.ceil((h.length * 1.2) / (reales[c] - 6)) : 1)));
  const cabe = (t, c) => entero(t) <= reales[c];
  const alto = ({ tipo, v }) => ({ titulo: 24, cabecera: tipo === 'cabecera' && 15 * renglones(v) + 3 })[tipo];
  let encabezados = [];
  const celdas = filas.map(({ tipo, v }, f) => {
    const ht = alto({ tipo, v });
    const abrir = `<row r="${f + 1}"${ht ? ` ht="${ht}" customHeight="1"` : ''}>`;
    const una = (valor, c, estilo) => celda(valor, `${letraColumna(c)}${f + 1}`, estilo);
    if (tipo === 'vacia') return `${abrir}</row>`;
    if (tipo === 'titulo' || tipo === 'subtitulo' || tipo === 'seccion') return `${abrir}${una(v[0], 0, () => ({ titulo: TITULO, subtitulo: SUBTITULO, seccion: SECCION })[tipo])}</row>`;
    if (tipo === 'cabecera') {
      encabezados = v;
      const fin = filas.findIndex((x, i) => i > f && x.tipo === 'cabecera');
      const suyas = filas.slice(f + 1, fin < 0 ? undefined : fin);
      const esNumero = (c) => suyas.some((x) => typeof x.v[c] === 'number'); // el encabezado se alinea como su columna
      return `${abrir}${v.map((h, c) => una(h, c, () => (esNumero(c) ? CABECERA_NUM : CABECERA))).join('')}</row>`;
    }
    const numero = (c) => (enteros.includes(encabezados[c]) || enteros.includes(v[0]) ? 'entero' : 'monto');
    const completa = Array.from({ length: Math.max(v.length, encabezados.length) }, (_, c) => v[c] ?? '');
    return `${abrir}${completa.map((valor, c) => una(valor, c, (formato) => (formato === 'texto' && cabe(valor, c) ? corto(tipo) : estiloDe(tipo, formato ?? numero(c))))).join('')}</row>`;
  }).join('');
  const horizontal = anchos.reduce((s, a) => s + a, 0) > 95;
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
    + '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>'
    + `<dimension ref="A1:${letraColumna(ancho - 1)}${filas.length}"/>`
    + `<sheetViews><sheetView showGridLines="0" workbookViewId="0"><selection activeCell="A${cabecera + 1}" sqref="A${cabecera + 1}"/></sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>`
    + `${columnas}<sheetData>${celdas}</sheetData>`
    + '<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>'
    + `<pageSetup orientation="${horizontal ? 'landscape' : 'portrait'}" fitToWidth="1" fitToHeight="0"/>`
    + '<headerFooter><oddFooter>&amp;L&amp;A&amp;RPágina &amp;P de &amp;N</oddFooter></headerFooter>'
    // NIT, NRC y códigos son texto a propósito: sin esto Excel les pone un triángulo verde
    + `<ignoredErrors><ignoredError sqref="A1:${letraColumna(ancho - 1)}${filas.length}" numberStoredAsText="1"/></ignoredErrors>${tabla ? '<tableParts count="1"><tablePart r:id="rId1"/></tableParts>' : ''}</worksheet>`;
}

/** La tabla de Excel: filtro y encabezados a la vista. Sin diseño propio (manda el de las celdas) y sin la fila de totales, para que ordenar no la mueva. */
function tablaXml(ref, encabezados) {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><table xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" id="1" name="Tabla1" displayName="Tabla1" ref="${ref}" totalsRowShown="0">`
    + `<autoFilter ref="${ref}"/><tableColumns count="${encabezados.length}">${encabezados.map((h, i) => `<tableColumn id="${i + 1}" name="${xml(h)}"/>`).join('')}</tableColumns></table>`;
}

function archivos(datos, opciones) {
  const tipo = 'application/vnd.openxmlformats-';
  const filas = armarFilas(datos, opciones);
  const cabecera = filas.findIndex((f) => f.tipo === 'cabecera') + 1;
  const varias = filas.filter((f) => f.tipo === 'cabecera').length > 1;
  const ancho = Math.max(...filas.map((f) => f.v.length));
  const ultima = filas.findLastIndex((f) => f.tipo !== 'total') + 1; // la última fila que no es de totales
  const tabla = !varias && ultima > cabecera ? `A${cabecera}:${letraColumna(ancho - 1)}${ultima}` : '';
  const hoja = xml(opciones.hoja.slice(0, 31));
  const enHoja = `'${hoja.replace(/'/g, "''")}'!`;
  const nombres = varias ? '' : `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">${enHoja}$${cabecera}:$${cabecera}</definedName></definedNames>`;
  return {
    '[Content_Types].xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>'
      + `<Override PartName="/xl/workbook.xml" ContentType="${tipo}officedocument.spreadsheetml.sheet.main+xml"/>`
      + `<Override PartName="/xl/worksheets/sheet1.xml" ContentType="${tipo}officedocument.spreadsheetml.worksheet+xml"/>`
      + `<Override PartName="/xl/styles.xml" ContentType="${tipo}officedocument.spreadsheetml.styles+xml"/>`
      + `${tabla ? `<Override PartName="/xl/tables/table1.xml" ContentType="${tipo}officedocument.spreadsheetml.table+xml"/>` : ''}</Types>`,
    '_rels/.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>',
    'xl/workbook.xml': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + `<sheets><sheet name="${hoja}" sheetId="1" r:id="rId1"/></sheets>${nombres}</workbook>`,
    'xl/_rels/workbook.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
      + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>'
      + '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>',
    'xl/styles.xml': estilosXml(),
    'xl/worksheets/sheet1.xml': hojaXml(filas, opciones, { ancho, cabecera, tabla }),
    ...(tabla && {
      'xl/worksheets/_rels/sheet1.xml.rels': '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
        + '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/table" Target="../tables/table1.xml"/></Relationships>',
      'xl/tables/table1.xml': tablaXml(tabla, filas[cabecera - 1].v),
    }),
  };
}

// --- ZIP sin compresión -------------------------------------------------------

const TABLA_CRC = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes) {
  let c = 0xFFFFFFFF;
  for (const b of bytes) c = TABLA_CRC[(c ^ b) & 0xFF] ^ (c >>> 8);
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/** { 'ruta': 'texto' } → bytes de un .zip ("stored"). */
export function zip(entradas) {
  const partes = [];
  const central = [];
  let desplazamiento = 0;
  const encabezado = (tam) => { const b = new Uint8Array(tam); return [b, new DataView(b.buffer)]; };

  for (const [ruta, texto] of Object.entries(entradas)) {
    const nombre = codificar(ruta);
    const datos = codificar(texto);
    const crc = crc32(datos);
    const [local, l] = encabezado(30);
    l.setUint32(0, 0x04034b50, true); l.setUint16(4, 20, true); l.setUint16(6, 0x0800, true); // 0x0800: nombres en UTF-8
    l.setUint32(14, crc, true); l.setUint32(18, datos.length, true); l.setUint32(22, datos.length, true);
    l.setUint16(26, nombre.length, true);
    partes.push(local, nombre, datos);

    const [cen, c] = encabezado(46);
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true);
    c.setUint32(16, crc, true); c.setUint32(20, datos.length, true); c.setUint32(24, datos.length, true);
    c.setUint16(28, nombre.length, true); c.setUint32(42, desplazamiento, true);
    central.push(cen, nombre);
    desplazamiento += 30 + nombre.length + datos.length;
  }

  const tamCentral = central.reduce((s, p) => s + p.length, 0);
  const [fin, f] = encabezado(22);
  f.setUint32(0, 0x06054b50, true);
  f.setUint16(8, central.length / 2, true); f.setUint16(10, central.length / 2, true);
  f.setUint32(12, tamCentral, true); f.setUint32(16, desplazamiento, true);

  const todo = [...partes, ...central, fin];
  const salida = new Uint8Array(todo.reduce((s, p) => s + p.length, 0));
  let i = 0;
  for (const p of todo) { salida.set(p, i); i += p.length; }
  return salida;
}

/**
 * @param {((string|number)[]|{tipo: string, v: (string|number)[]})[]} filas  la primera es la cabecera, salvo que alguna traiga
 *        tipo 'cabecera'. Tipos: 'normal', 'enc' (encabezado de grupo), 'grupo' (negrita), 'total', 'seccion' (título de un bloque)
 *        y 'cabecera'. Con varias cabeceras (varios bloques) no hay tabla ni filtro. En una tabla no se puede repetir un encabezado ni dejarlo vacío. [] es una fila en blanco.
 * @param {{hoja?: string, anchos?: number[], totales?: boolean, titulo?: string, subtitulo?: string[], enteros?: string[]}} [opciones]
 *        anchos en caracteres, uno por columna; totales: la última fila es de totales; enteros: encabezados de las columnas (o primer
 *        texto de la fila) que son cantidades y no dinero
 * @returns {Uint8Array} bytes del .xlsx
 */
export function crearXlsx(filas, { hoja = 'Hoja1', anchos = [], totales = false, titulo = '', subtitulo = [], enteros = [] } = {}) {
  return zip(archivos(filas, { hoja, anchos, totales, titulo, subtitulo, enteros }));
}

export const TIPO_XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

// La tabla sale del propio navegador: los 256 bytes leídos como Windows-1252
const BYTE_1252 = new Map([...new TextDecoder('windows-1252').decode(Uint8Array.from({ length: 256 }, (_, i) => i))].map((c, i) => [c, i]));

/** Texto en Windows-1252, como los archivos que el auditor ya sube a Hacienda (ñ = byte 241). Lo que no existe ahí sale como "?". */
export const aWindows1252 = (texto) => Uint8Array.from([...texto.normalize('NFC')], (c) => BYTE_1252.get(c) ?? 63);

/** Descarga un archivo desde el navegador (xlsx, csv...). */
export function descargar(nombreArchivo, contenido, tipo = TIPO_XLSX) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  a.download = nombreArchivo;
  a.click();
  URL.revokeObjectURL(a.href);
}
