import { test } from 'node:test';
import assert from 'node:assert/strict';
import { campoHora, diasDelMes, horasEntre, leerHora, moverMes } from '../js/utils/selectores.js';

test('diasDelMes: semanas completas de domingo a sábado, sin saltarse ni repetir días', () => {
  const dic = diasDelMes('2026-12');
  assert.equal(dic[0], '2026-11-29');
  assert.equal(dic.at(-1), '2027-01-02');
  for (let anio = 2024; anio <= 2028; anio++) {
    for (let m = 1; m <= 12; m++) {
      const mes = `${anio}-${String(m).padStart(2, '0')}`;
      const dias = diasDelMes(mes);
      assert.equal(dias.length % 7, 0, mes);
      assert.equal(new Set(dias).size, dias.length, mes);
      assert.equal(dias.filter((d) => d.startsWith(mes)).length, new Date(anio, m, 0).getDate(), mes);
    }
  }
});

test('moverMes cruza de año', () => {
  assert.equal(moverMes('2026-12', 1), '2027-01');
  assert.equal(moverMes('2026-01', -1), '2025-12');
  assert.equal(moverMes('2026-05', -12), '2025-05');
});

test('horasEntre: cada 15 minutos, con los dos extremos', () => {
  assert.deepEqual(horasEntre('08:00', '09:00'), ['08:00', '08:15', '08:30', '08:45', '09:00']);
  assert.deepEqual(horasEntre('08:10', '08:30'), ['08:15', '08:30']);
});

test('leerHora: lo que se escribe a mano queda en HH:MM de 24 horas', () => {
  const leer = (t) => leerHora(t, '08:00', '18:00');
  const casos = {
    '10:20': '10:20', 1020: '10:20', 8: '08:00', '2:20': '14:20', 220: '14:20', '14:20': '14:20',
    '2:20 pm': '14:20', '2:20 p. m.': '14:20', '9 am': '09:00', '12:00 m.': '12:00', '12:30 am': '00:30', '7:45 a. m.': '07:45',
  };
  for (const [texto, esperado] of Object.entries(casos)) assert.equal(leer(texto), esperado, texto);
  for (const malo of ['', 'hola', '25:00', '10:75', '14:00 am', '0 pm']) assert.equal(leer(malo), '', malo);
});

test('campoHora muestra 12 horas y guarda 24', () => {
  const html = campoHora({ nombre: 'inicio-0', valor: '14:30' });
  assert.match(html, /name="inicio-0" value="14:30"/);
  assert.match(html, /<span>2:30 p\. m\.<\/span>/);
});
