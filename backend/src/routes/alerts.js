// Avisos guardados para los supervisores (los mismos que llegan en vivo por el socket)
const router = require('express').Router();
const { query } = require('../db');
const { authenticate, supervisorOnly } = require('../middleware/auth');
const { handle } = require('../middleware/handle');

const MAX = 100;

router.use(authenticate, supervisorOnly);

// GET /api/alerts → { alerts: los últimos 100, del más viejo al más nuevo; seenAt: hasta cuándo los vio este supervisor }
router.get('/', handle(async (req, res) => {
  const [{ rows }, { rows: [u] }] = await Promise.all([
    query(`SELECT data FROM (
             SELECT data, created_at FROM alerts WHERE tenant_id=$1 ORDER BY created_at DESC LIMIT $2
           ) x ORDER BY created_at`, [req.user.tenantId, MAX]),
    query('SELECT alerts_seen_at FROM users WHERE id=$1', [req.user.id]),
  ]);
  res.json({ alerts: rows.map(r => r.data), seenAt: u?.alerts_seen_at || null });
}, 'Error al obtener alertas'));

// POST /api/alerts/seen → marca como vistos los avisos hasta ahora (para este supervisor)
router.post('/seen', handle(async (req, res) => {
  const { rows: [u] } = await query(
    'UPDATE users SET alerts_seen_at=NOW() WHERE id=$1 AND tenant_id=$2 RETURNING alerts_seen_at',
    [req.user.id, req.user.tenantId]);
  res.json({ seenAt: u?.alerts_seen_at || null });
}, 'Error al marcar alertas'));

module.exports = router;
