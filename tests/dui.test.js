import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duiValido } from '../js/utils/formato.js';

test('el último dígito del DUI es verificador (el que revisa Hacienda, rechazo 096)', () => {
  assert.equal(duiValido('21415455-4'), true);   // el ejemplo de Katherine: suma 126 → 4
  assert.equal(duiValido('21415455-1'), false);  // el que rechazó Hacienda
  assert.equal(duiValido('214154554'), true);    // sin guion también
  assert.equal(duiValido('00000000-0'), true);
  assert.equal(duiValido('00000000-4'), false);  // los ejemplos viejos del contrato no existían
  assert.equal(duiValido('00000000-7'), false);
  assert.equal(duiValido('01234567-'), false);   // le falta el dígito
  assert.equal(duiValido(''), false);
  assert.equal(duiValido(null), false);
  assert.equal(duiValido('10000002-7'), true);   // 1×9 + 2×2 = 13 → 7
  assert.equal(duiValido('00000005-0'), true);   // 5×2 = 10, múltiplo de 10 → 0 (no 10)
  assert.equal(duiValido('00000005-1'), false);
});
