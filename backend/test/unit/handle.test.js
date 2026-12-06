// Pruebas del envoltorio de handlers y del evento de break asignado
const test = require('node:test');
const assert = require('node:assert/strict');
const { handle } = require('../../src/middleware/handle');
const { breakEvent } = require('../../src/lib/breakService');

const fakeRes = () => {
  const r = { headersSent: false, statusCode: 200, body: null };
  r.status = c => { r.statusCode = c; return r; };
  r.json = b => { r.body = b; r.headersSent = true; return r; };
  return r;
};
const req = { method: 'GET', originalUrl: '/api/x' };

test('handle: si el handler responde, no interviene', async () => {
  const res = fakeRes();
  await handle(async (_q, s) => s.json({ ok: true }), 'Error X')(req, res);
  assert.deepEqual([res.statusCode, res.body], [200, { ok: true }]);
});

test('handle: si el handler falla, responde 500 con el mensaje indicado', async t => {
  t.mock.method(console, 'error', () => {});
  const res = fakeRes();
  await handle(async () => { throw new Error('boom'); }, 'Error X')(req, res);
  assert.deepEqual([res.statusCode, res.body], [500, { error: 'Error X' }]);
  assert.equal(console.error.mock.callCount(), 1);
});

test('handle: si ya respondió antes de fallar, no responde dos veces', async t => {
  t.mock.method(console, 'error', () => {});
  const res = fakeRes();
  await handle(async (_q, s) => { s.json({ ok: true }); throw new Error('después'); })(req, res);
  assert.deepEqual([res.statusCode, res.body], [200, { ok: true }]);
});

test('breakEvent: arma el evento desde la fila de la base', () => {
  assert.deepEqual(
    breakEvent({ session_id: 's1', user_id: 'u1', break_start: '12:00:00', break_end: '12:45:00', lunch_mins: 45, id: 'b1' }),
    { sessionId: 's1', userId: 'u1', breakStart: '12:00', breakEnd: '12:45', lunchMins: 45 });
});
