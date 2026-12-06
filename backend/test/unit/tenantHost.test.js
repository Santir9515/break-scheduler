// Pruebas de la identificación del cliente por dominio
const test = require('node:test');
const assert = require('node:assert/strict');
const { classifyHost, slugProblem, isOwnOrigin } = require('../../src/lib/tenantHost');
const { authenticate, authenticatePlatform, signToken } = require('../../src/middleware/auth');

const BASE = 'breaks.ejemplo.com';

test('classifyHost: dominio base, panel, cliente y ajenos', () => {
  assert.deepEqual(classifyHost('breaks.ejemplo.com', BASE), { kind: 'base' });
  assert.deepEqual(classifyHost('Breaks.Ejemplo.com:443', BASE), { kind: 'base' });
  assert.deepEqual(classifyHost('admin.breaks.ejemplo.com', BASE), { kind: 'platform' });
  assert.deepEqual(classifyHost('claro.breaks.ejemplo.com', BASE), { kind: 'tenant', slug: 'claro' });
  assert.deepEqual(classifyHost('claro-cba.breaks.ejemplo.com.', BASE), { kind: 'tenant', slug: 'claro-cba' });
  assert.equal(classifyHost('a.b.breaks.ejemplo.com', BASE).kind, 'other');   // dos niveles
  assert.equal(classifyHost('www.breaks.ejemplo.com', BASE).kind, 'other');   // reservado
  assert.equal(classifyHost('xbreaks.ejemplo.com', BASE).kind, 'other');      // no es subdominio
  assert.equal(classifyHost('otro.com', BASE).kind, 'other');
  assert.deepEqual(classifyHost('claro.localhost:5173', 'localhost'), { kind: 'tenant', slug: 'claro' });
  assert.deepEqual(classifyHost('', BASE), { kind: 'base' });
});

test('slugProblem: formato y reservados', () => {
  for (const ok of ['claro', 'claro-cba', 'c1', 'a']) assert.equal(slugProblem(ok), null, ok);
  for (const bad of ['', 'Claro', '-claro', 'claro-', 'cla ro', 'cla.ro', 'x'.repeat(51), undefined]) {
    assert.ok(slugProblem(bad), String(bad));
  }
  assert.match(slugProblem('admin'), /reservado/);
  assert.match(slugProblem('www'), /reservado/);
});

test('isOwnOrigin: acepta el dominio base y sus subdominios, nada más', () => {
  assert.ok(isOwnOrigin('https://breaks.ejemplo.com', BASE));
  assert.ok(isOwnOrigin('https://claro.breaks.ejemplo.com', BASE));
  assert.ok(isOwnOrigin('https://admin.breaks.ejemplo.com', BASE));
  assert.ok(!isOwnOrigin('https://breaks.ejemplo.com.malo.com', BASE));
  assert.ok(!isOwnOrigin('https://malo.com', BASE));
  assert.ok(!isOwnOrigin('javascript:alert(1)', BASE));
  assert.ok(!isOwnOrigin('basura', BASE));
});

// Ejecuta un middleware con un token; devuelve el status (200 si llamó a next)
const run = (mw, payload) => new Promise(resolve => {
  let status = 200;
  const res = { status: c => { status = c; return res; }, json: () => { resolve(status); return res; } };
  mw({ headers: { authorization: `Bearer ${signToken(payload)}` }, originalUrl: '/api/sessions' }, res, () => resolve(status));
});

test('los tokens de plataforma y de cliente no se mezclan', async () => {
  const platform = { id: 'p1', username: 'admin', role: 'platform' };
  const sup = { id: 'u1', tenantId: 't1', role: 'supervisor', dni: 'admin' };
  assert.equal(await run(authenticate, platform), 401);
  assert.equal(await run(authenticatePlatform, sup), 401);
  assert.equal(await run(authenticatePlatform, platform), 200);
  assert.equal(await run(authenticate, sup), 200);
});

test('authenticate: token que ya no está vigente (baja, cliente inactivo, contraseña cambiada) → 401', async () => {
  const { setTokenCheck } = require('../../src/middleware/auth');
  setTokenCheck(async u => u.tenantId === 'inactivo' ? 'La organización está inactiva' : u.pv !== 5 ? 'Tu contraseña cambió' : null);
  try {
    assert.equal(await run(authenticate, { id: 'u1', tenantId: 'inactivo', role: 'advisor', pv: 5 }), 401);
    assert.equal(await run(authenticate, { id: 'u1', tenantId: 't1', role: 'advisor', pv: 4 }), 401);
    assert.equal(await run(authenticate, { id: 'u1', tenantId: 't1', role: 'advisor', pv: 5 }), 200);
  } finally { setTokenCheck(async () => null); }
});
