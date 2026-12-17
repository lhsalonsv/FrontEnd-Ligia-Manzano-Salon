import { test } from 'node:test';
import assert from 'node:assert/strict';
import { crc32 as crcNode } from 'node:zlib';
import { aWindows1252, crearXlsx, crc32, letraColumna, serieDeFecha } from '../js/utils/xlsx.js';

/** Lee un .zip "stored" con el directorio central: { ruta: texto }, y revisa el CRC de cada archivo. */
function leerZip(bytes) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const fin = bytes.length - 22;
  assert.equal(v.getUint32(fin, true), 0x06054b50, 'fin del directorio central');
  const total = v.getUint16(fin + 10, true);
  let p = v.getUint32(fin + 16, true);
  const archivos = {};
  for (let n = 0; n < total; n++) {
    assert.equal(v.getUint32(p, true), 0x02014b50);
    const crc = v.getUint32(p + 16, true);
    const tam = v.getUint32(p + 20, true);
    const largoNombre = v.getUint16(p + 28, true);
    const local = v.getUint32(p + 42, true);
    const nombre = new TextDecoder().decode(bytes.subarray(p + 46, p + 46 + largoNombre));
    assert.equal(v.getUint32(local, true), 0x04034b50, `encabezado local de ${nombre}`);
    const inicio = local + 30 + v.getUint16(local + 26, true);
    const datos = bytes.subarray(inicio, inicio + tam);
    assert.equal(crc32(datos), crc, `CRC de ${nombre}`);
    archivos[nombre] = new TextDecoder().decode(datos);
    p += 46 + largoNombre;
  }
  return archivos;
}

test('crc32 igual al de zlib', () => {
  const datos = new TextEncoder().encode('Bitácora · Ligia Manzano Salón');
  assert.equal(crc32(datos), crcNode(datos));
});

test('letras de columna', () => {
  assert.deepEqual([0, 5, 25, 26, 27, 51, 52].map(letraColumna), ['A', 'F', 'Z', 'AA', 'AB', 'AZ', 'BA']);
});

test('el .xlsx trae las partes que Excel exige y el texto escapado', () => {
  const archivos = leerZip(crearXlsx([
    ['Fecha y hora', 'Quién', 'Qué pasó'],
    ['2026-11-21 1:15 p. m.', 'Ligia Manzano', 'Anuló la factura <0406> de "Lucía" & cía.'],
  ], { hoja: 'Bitácora 2026-11-21', anchos: [20, 18, 60] }));
  assert.deepEqual(Object.keys(archivos).sort(), ['[Content_Types].xml', '_rels/.rels', 'xl/_rels/workbook.xml.rels', 'xl/styles.xml', 'xl/tables/table1.xml', 'xl/workbook.xml',
    'xl/worksheets/_rels/sheet1.xml.rels', 'xl/worksheets/sheet1.xml']);
  const hoja = archivos['xl/worksheets/sheet1.xml'];
  assert.match(hoja, /<c r="A1" s="17" t="inlineStr">/); // cabecera
  assert.match(hoja, /<c r="C2" s="22" t="inlineStr"><is><t xml:space="preserve">Anuló la factura &lt;0406&gt; de &quot;Lucía&quot; &amp; cía\.<\/t>/);
  assert.match(archivos['xl/tables/table1.xml'], /ref="A1:C2".*<autoFilter ref="A1:C2"\/><tableColumns count="3"><tableColumn id="1" name="Fecha y hora"\/>/);
  assert.match(archivos['xl/workbook.xml'], /<sheet name="Bitácora 2026-11-21"/);
});

test('números y fechas de verdad, cantidades sin decimales y la fila de totales resaltada', () => {
  const archivos = leerZip(crearXlsx([
    ['Fecha', 'Gravado', 'Facturas'],
    ['05/11/2026', 200, 26],
    ['Totales', 1234.5, 26],
  ], { totales: true, enteros: ['Facturas'] }));
  const hoja = archivos['xl/worksheets/sheet1.xml'];
  assert.match(hoja, /<c r="A2" s="4"><v>46331<\/v><\/c><c r="B2" s="2"><v>200<\/v><\/c><c r="C2" s="3"><v>26<\/v><\/c>/); // fecha, monto y cantidad
  assert.match(hoja, /<c r="A3" s="13" t="inlineStr">.*<c r="B3" s="14"><v>1234.5<\/v><\/c><c r="C3" s="15">/);             // fila de totales
  assert.match(archivos['xl/tables/table1.xml'], /<autoFilter ref="A1:C2"\/>/); // los totales quedan fuera: ordenar no los mueve
  assert.match(archivos['xl/styles.xml'], /<cellXfs count="26">/);
  assert.equal(archivos['xl/styles.xml'].match(/<xf /g).length, 27); // los 26 y el de cellStyleXfs
});

test('el CSV de Hacienda va en Windows-1252: la ñ y las tildes son un byte', () => {
  assert.deepEqual([...aWindows1252('MUÑOZ;é\r\n')], [77, 85, 209, 79, 90, 59, 233, 13, 10]);
  assert.deepEqual([...aWindows1252('n\u0303')], [241]); // ñ escrita como n + tilde
  assert.deepEqual([...aWindows1252('漢')], [63]);
});

test('con título la tabla empieza más abajo; con varios bloques o sin datos no hay tabla, y nunca hay paneles fijos (dejan una línea)', () => {
  const hoja = (filas, o) => { const z = leerZip(crearXlsx(filas, o)); return z['xl/worksheets/sheet1.xml'] + (z['xl/tables/table1.xml'] ?? ''); };
  const una = hoja([['Fecha', 'Monto'], ['2026-11-05', -3]], { titulo: 'Compras', subtitulo: ['Salón', undefined, 'Mes'] });
  assert.match(una, /<autoFilter ref="A5:B6"\/>/); // título, 2 líneas, una en blanco y la cabecera
  assert.doesNotMatch(una, /<pane/);
  const bloque = [{ tipo: 'seccion', v: ['A'] }, { tipo: 'cabecera', v: ['X'] }, [1]];
  const dos = hoja([...bloque, [], ...bloque]);
  assert.doesNotMatch(dos, /autoFilter|tablePart|<pane/);
  assert.doesNotMatch(hoja([['Fecha', 'Monto'], ['Totales', 0]], { totales: true }), /tablePart/);
});

test('un código largo ensancha su columna: partido en dos renglones no se ve completo', () => {
  const hoja = leerZip(crearXlsx([['Sello', 'Nota'], ['2026'.padEnd(40, 'A'), 'dos palabras']], { anchos: [10, 20] }))['xl/worksheets/sheet1.xml'];
  assert.match(hoja, /min="1" max="1" width="52"/);
  assert.match(hoja, /min="2" max="2" width="22"/);
  assert.match(hoja, /<c r="B2" s="22"/); // cabe en un renglón: sin «Ajustar texto»
  const larga = leerZip(crearXlsx([['Nota'], ['una nota que no cabe en un solo renglón']], { anchos: [20] }))['xl/worksheets/sheet1.xml'];
  assert.match(larga, /<c r="A2" s="1"/);
  const casi = leerZip(crearXlsx([['Cliente'], ['Empresa de ejemplo, S.A.']], { anchos: [22] }))['xl/worksheets/sheet1.xml'];
  assert.match(casi, /width="31" customWidth="1"\/><\/cols>.*<c r="A2" s="22"/); // por poco no cabe: la columna crece
});

test('serieDeFecha: el día de Excel; lo que no es una fecha queda como texto', () => {
  assert.equal(serieDeFecha('1900-03-01'), 61);
  assert.equal(serieDeFecha('2026-11-05'), serieDeFecha('05/11/2026'));
  assert.deepEqual(['2026-02-30', '2026-11', '05/11/2026 1:15 p. m.', 'DTE 09'].map(serieDeFecha), [null, null, null, null]);
});
