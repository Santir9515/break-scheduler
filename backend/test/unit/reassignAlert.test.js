// Pruebas del aviso de reasignación para supervisores
const test = require('node:test');
const assert = require('node:assert/strict');
const { reassignmentAlert, emitReassigned, supervisorsRoom } = require('../../src/lib/breakService');

// Cliente falso: responde los nombres de los usuarios pedidos
const NAMES = { u1: 'Ana Gómez', u2: 'Beto Ruiz', u3: 'Caro Paz' };
const client = { query: async (_sql, [ids]) => ({ rows: ids.filter(id => NAMES[id]).map(id => ({ id, name: NAMES[id] })) }) };

test('reassignmentAlert: sin cambios no hay aviso', async () => {
  assert.equal(await reassignmentAlert(client, { reason: 'auto', leavingUserIds: ['u1'], changed: [] }), null);
});

test('reassignmentAlert: arma el aviso con nombres, motivo y breaks nuevos', async () => {
  const a = await reassignmentAlert(client, {
    reason: 'auto', leavingUserIds: ['u1', 'u3'],
    changed: [{ userId: 'u2', breakStart: '13:00', breakEnd: '13:45' }, { userId: 'zz', breakStart: '14:00', breakEnd: '14:30' }],
  });
  assert.equal(a.type, 'reassignment');
  assert.equal(a.reason, 'auto');
  assert.equal(a.leaving, 'Ana Gómez, Caro Paz');
  assert.deepEqual(a.changed, [
    { name: 'Beto Ruiz', breakStart: '13:00', breakEnd: '13:45' },
    { name: 'Asesor', breakStart: '14:00', breakEnd: '14:30' },
  ]);
  assert.match(a.id, /^[0-9a-f-]{36}$/);
  assert.ok(!Number.isNaN(Date.parse(a.timestamp)));
});

test('emitReassigned: va solo a la sala de supervisores del tenant, y nada si no hay aviso', () => {
  const sent = [];
  const io = { to: room => ({ emit: (ev, data) => sent.push({ room, ev, data }) }) };
  emitReassigned(io, 't1', null);
  assert.equal(sent.length, 0);
  emitReassigned(io, 't1', { id: 'x' });
  assert.deepEqual(sent, [{ room: supervisorsRoom('t1'), ev: 'breaks:reassigned', data: { id: 'x' } }]);
  assert.notEqual(supervisorsRoom('t1'), 't1');
});
