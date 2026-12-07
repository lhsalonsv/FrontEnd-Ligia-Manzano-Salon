import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizarCodigo, revisarCodigo, revisarLetra, siguienteCodigo } from '../js/utils/codigos.js';

test('la serie sigue después del sistema anterior y de lo que ya hay, con al menos 3 dígitos', () => {
  assert.equal(siguienteCodigo('S', []), 'S105');                    // el sistema anterior llega a S104
  assert.equal(siguienteCodigo('S', ['S104', 'S120', 'C200']), 'S121');
  assert.equal(siguienteCodigo('V', ['P-0001', 'V005']), 'V386');     // P-#### no cuenta para la V
  assert.equal(siguienteCodigo('Z', []), 'Z001');                    // serie nueva
  assert.equal(siguienteCodigo('Z', ['Z999']), 'Z1000');
  assert.equal(siguienteCodigo('S', ['S-01', 'SA1']), 'S105');       // códigos raros no rompen la serie
  assert.equal(siguienteCodigo(null, ['S001']), null);               // especialidad sin letra: sin código
});

test('código y letra se revisan como la API', () => {
  assert.equal(normalizarCodigo(' s 105 '), 'S105');
  assert.equal(revisarCodigo('S105'), null);
  assert.equal(revisarCodigo('P-0001'), null);
  assert.match(revisarCodigo('S 105'), /25 letras/);
  assert.match(revisarCodigo('A'.repeat(26)), /25 letras/);
  assert.equal(revisarLetra('S'), null);
  assert.match(revisarLetra('V'), /sin la V/);
  assert.match(revisarLetra('s'), /A a la Z/);
});
