const router = require('express').Router();
const { query, withTx } = require('../db');
const { authenticate, supervisorOnly } = require('../middleware/auth');
const { todayISO, addDays } = require('../lib/time');
const { assignForSession, emitAssigned } = require('../lib/breakService');

router.use(authenticate);

// Asigna el break de una sesión.
// Supervisor: recalcula siempre (reasignar). Asesor: solo su sesión y sin pisar un break existente.
router.post('/assign/:sessionId', async (req, res) => {
  try {
    const isSup = req.user.role === 'supervisor';
    if (!isSup) {
      const { rows } = await query('SELECT 1 FROM sessions WHERE id=$1 AND user_id=$2', [req.params.sessionId, req.user.id]);
      if (!rows.length) return res.status(403).json({ error: 'No podés asignar el break de otra persona' });
    }
    const out = await withTx(c => assignForSession(c, req.user.tenantId, req.params.sessionId, { force: isSup }));
    if (!out) return res.status(404).json({ error: 'Sesión activa no encontrada' });

    if (out.created) {
      emitAssigned(req.app.get('io'), req.user.tenantId, {
        sessionId: req.params.sessionId, userId: out.row.user_id,
        breakStart: out.row.break_start.slice(0, 5), breakEnd: out.row.break_end.slice(0, 5),
        lunchMins: out.row.lunch_mins,
      });
    }
    res.json(out.row);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al asignar break' });
  }
});

router.get('/', supervisorOnly, async (req, res) => {
  try {
    const { rows } = await query(
      `SELECT b.*, u.name, u.dni, s.actual_start, s.actual_end
       FROM breaks b
       JOIN sessions s ON s.id = b.session_id
       JOIN users u ON u.id = b.user_id
       WHERE b.tenant_id=$1 AND s.active = true AND s.day_date >= $2
       ORDER BY b.break_start ASC`, [req.user.tenantId, addDays(todayISO(), -1)]);
    res.json(rows);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al obtener breaks' });
  }
});

module.exports = router;
