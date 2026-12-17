const router = require('express').Router();
const { query, withTx } = require('../db');
const { authenticate } = require('../middleware/auth');
const { handle } = require('../middleware/handle');
const { assignForSession, breakEvent, emitAssigned, missedAlert, emitReassigned } = require('../lib/breakService');

router.use(authenticate);

// Asigna el break de una sesión.
// Supervisor: recalcula siempre (reasignar). Asesor: solo su sesión y sin pisar un break existente.
router.post('/assign/:sessionId', handle(async (req, res) => {
  const isSup = req.user.role === 'supervisor';
  if (!isSup) {
    const { rows } = await query('SELECT 1 FROM sessions WHERE id=$1 AND user_id=$2', [req.params.sessionId, req.user.id]);
    if (!rows.length) return res.status(403).json({ error: 'No podés asignar el break de otra persona' });
  }
  const out = await withTx(async c => {
    const r = await assignForSession(c, req.user.tenantId, req.params.sessionId, { force: isSup });
    if (r?.missed && r.firstTime) r.alert = await missedAlert(c, req.user.tenantId, r);
    return r;
  });
  if (!out) return res.status(404).json({ error: 'Sesión activa no encontrada' });
  if (out.missed) {
    emitReassigned(req.app.get('io'), req.user.tenantId, out.alert);
    return res.status(409).json({
      code: 'BREAK_WINDOW_PASSED',
      error: out.kept
        ? 'No queda un horario de almuerzo posterior a este momento: se mantiene el actual'
        : 'Ya pasó el horario posible de almuerzo de esta jornada: no se asigna break',
    });
  }
  if (out.created) emitAssigned(req.app.get('io'), req.user.tenantId, breakEvent(out.row));
  res.json(out.row);
}, 'Error al asignar break'));

module.exports = router;
