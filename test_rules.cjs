const assert = require('node:assert/strict');
function tribute(level, sn='') {
  if (sn === 'SN-BYHQPJJ' || sn === 'SN-Q5WUDC8') return 1; // Força Delta/Gamma: texto específico
  if (sn === 'SN-P6P6RY4') return -1; // Alpha Dominion Zero: somente por efeito
  if (level >= 1 && level <= 4) return 0;
  if (level >= 5 && level <= 7) return 1;
  if (level >= 8 && level <= 10) return 2;
  if (level > 10) return 2;
  return 0;
}
assert.equal(tribute(1), 0);
assert.equal(tribute(2), 0);
assert.equal(tribute(3), 0);
assert.equal(tribute(4), 0);
assert.equal(tribute(5), 1);
assert.equal(tribute(6), 1);
assert.equal(tribute(7), 1);
assert.equal(tribute(8), 2);
assert.equal(tribute(9), 2);
assert.equal(tribute(10), 2);
assert.equal(tribute(7, 'SN-BYHQPJJ'), 1);
assert.equal(tribute(7, 'SN-Q5WUDC8'), 1);
assert.equal(tribute(10, 'SN-P6P6RY4'), -1);
console.log('13 testes de tributos aprovados.');
