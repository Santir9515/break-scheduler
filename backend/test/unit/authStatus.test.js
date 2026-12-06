// Pruebas de la vigencia de los tokens de usuarios de clientes (con la base simulada)
const test = require('node:test');
const assert = require('node:assert/strict');

// Base simulada: filas por id de usuario y cuántas consultas se hicieron
const rows = {};
let queries = 0;
require.cache[require.resolve('../../src/db')] = {
  exports: { query: async (_sql, [id]) => { queries++; return { rows: rows[id] ? [rows[id]] : [] }; } },
};
const { tokenProblem, passwordVersion, forgetUser, forgetAll } = require('../../src/lib/authStatus');

const CHANGED = new Date('2026-12-06T15:00:00.123Z');

test('passwordVersion: 0 si nunca cambió, la fecha en ms si cambió', () => {
  assert.equal(passwordVersion({ password_changed_at: null }), 0);
  assert.equal(passwordVersion({ password_changed_at: CHANGED }), CHANGED.getTime());
});

test('tokenProblem: vigente, contraseña cambiada, usuario o cliente inactivo', async () => {
  rows.u1 = { active: true, tenant_active: true, password_changed_at: null };
  assert.equal(await tokenProblem({ id: 'u1' }), null, 'token viejo sin marca, contraseña nunca cambiada: vale');

  rows.u1.password_changed_at = CHANGED; forgetUser('u1');
  assert.match(await tokenProblem({ id: 'u1' }), /contraseña cambió/, 'token viejo después de un cambio');
  assert.equal(await tokenProblem({ id: 'u1', pv: CHANGED.getTime() }), null, 'token emitido con la marca nueva');

  rows.u1.active = false; forgetUser('u1');
  assert.match(await tokenProblem({ id: 'u1', pv: CHANGED.getTime() }), /inactivo/);
  rows.u1.active = true; rows.u1.tenant_active = false; forgetAll();
  assert.match(await tokenProblem({ id: 'u1', pv: CHANGED.getTime() }), /organización/);
  assert.match(await tokenProblem({ id: 'nadie' }), /inexistente/);
});

test('tokenProblem: usa el caché hasta que se borra la entrada', async () => {
  rows.u2 = { active: true, tenant_active: true, password_changed_at: null };
  const before = queries;
  await tokenProblem({ id: 'u2' });
  await tokenProblem({ id: 'u2' });
  assert.equal(queries - before, 1, 'una sola consulta mientras está en caché');
  rows.u2.active = false;
  assert.equal(await tokenProblem({ id: 'u2' }), null, 'sin borrar el caché todavía ve el estado anterior');
  forgetUser('u2');
  assert.match(await tokenProblem({ id: 'u2' }), /inactivo/, 'al borrar la entrada el corte es inmediato');
});
