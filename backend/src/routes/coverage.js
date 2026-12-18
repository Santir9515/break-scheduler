// Cobertura proyectada de las próximas 2 horas con los cupos sugeridos (solo supervisores)
const router = require('express').Router();
const { query } = require('../db');
const { authenticate, supervisorOnly } = require('../middleware/auth');
const { handle } = require('../middleware/handle');
const { upcomingCoverage } = require('../lib/coverage');

router.use(authenticate, supervisorOnly);

// GET /api/coverage/upcoming → [{ campaignId, intervals: [{ date, interval, required, projected, pct, current, cupos }] }]
router.get('/upcoming', handle(async (req, res) => {
  res.json({ campaigns: await upcomingCoverage({ query }, req.user.tenantId) });
}, 'Error al calcular la cobertura'));

module.exports = router;
