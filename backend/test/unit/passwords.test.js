// Pruebas de la política de contraseñas y del bloqueo hasta cambiar la contraseña inicial
const test = require('node:test');
const assert = require('node:assert/strict');
const { newPasswordProblem, isShortPwd } = require('../../src/lib/passwords');
const { authenticate, signToken } = require('../../src/middleware/auth');

test('newPasswordProblem: largo mínimo, distinta de la actual y del legajo', () => {
  const ctx = { dni: '30111222', current: '30111222' };
  assert.match(newPasswordProblem('abc', ctx), /al menos 6/);
  assert.match(newPasswordProblem(undefined, ctx), /al menos 6/);
  assert.match(newPasswordProblem('30111222', ctx), /distinta de la actual/);
  assert.match(newPasswordProblem('30111222', { dni: '30111222', current: 'otra-vieja' }), /legajo/);
  assert.match(newPasswordProblem(' ADMIN ', { dni: 'admin', current: 'x' }), /legajo/);
  assert.equal(newPasswordProblem('Nueva-clave-1', ctx), null);
  assert.ok(isShortPwd('12345') && !isShortPwd('123456'));
});

// Ejecuta el middleware con un token y una URL; devuelve el status (200 si dejó pasar)
const run = (payload, url) => {
  const req = { headers: { authorization: `Bearer ${signToken(payload)}` }, originalUrl: url };
  let status = 200, body = null;
  const res = { status: c => { status = c; return res; }, json: b => { body = b; return res; } };
  authenticate(req, res, () => {});
  return { status, body };
};
const USER = { id: 'u1', tenantId: 't1', role: 'advisor', dni: '30111222' };

test('authenticate: con cambio pendiente solo deja pasar /me y el cambio de contraseña', () => {
  const pending = { ...USER, mustChangePassword: true };
  assert.equal(run(pending, '/api/auth/me').status, 200);
  assert.equal(run(pending, '/api/auth/change-password').status, 200);
  for (const url of ['/api/sessions', '/api/sessions/me', '/api/breaks/assign/x', '/api/users?x=1', '/api/auth/me/../../sessions']) {
    const r = run(pending, url);
    assert.equal(r.status, 403, url);
    assert.equal(r.body.code, 'PASSWORD_CHANGE_REQUIRED');
  }
});

test('authenticate: sin cambio pendiente deja pasar todo; token inválido → 401', () => {
  assert.equal(run(USER, '/api/sessions').status, 200);
  let status;
  const res = { status: c => { status = c; return res; }, json: () => res };
  authenticate({ headers: { authorization: 'Bearer basura' }, originalUrl: '/api/sessions' }, res, () => {});
  assert.equal(status, 401);
});

test('newPasswordProblem: mínimo y nombre del identificador configurables (panel de plataforma)', () => {
  const opts = { dni: 'ana.ops', current: 'inicial-ana-1', min: 10, idLabel: 'tu nombre de usuario' };
  assert.match(newPasswordProblem('corta-123', opts), /al menos 10/);
  assert.equal(newPasswordProblem('ANA.OPSxxx', opts), null);
  assert.match(newPasswordProblem('Ana.Ops', { ...opts, min: 6 }), /tu nombre de usuario/);
});
