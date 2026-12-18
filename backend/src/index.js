const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const jwt = require('jsonwebtoken');
const config = require('./config');
const { pool } = require('./db');
const { supervisorsRoom } = require('./lib/breakService');
const { isOwnOrigin } = require('./lib/tenantHost');
const { tokenProblem } = require('./lib/authStatus');
const { setTokenCheck } = require('./middleware/auth');

setTokenCheck(tokenProblem);

const app = express();
app.set('trust proxy', 1); // detrás de Caddy
const server = http.createServer(app);

const corsOrigin = (origin, cb) => {
  // FRONTEND_URL, el dominio base y los subdominios de clientes (admin.<dominio> incluido)
  if (!origin || config.frontendUrls.includes(origin) || isOwnOrigin(origin, config.baseDomain)) return cb(null, true);
  cb(new Error('Origen no permitido por CORS'));
};

// ── Socket.io: autenticado con el mismo JWT; cada tenant en su sala ──
const io = new Server(server, { cors: { origin: corsOrigin, methods: ['GET', 'POST'] } });
io.use(async (socket, next) => {
  try {
    const u = jwt.verify(socket.handshake.auth?.token || '', config.jwtSecret);
    if (u.mustChangePassword) throw new Error('cambio de contraseña pendiente');
    if (!u.tenantId || u.role === 'platform') throw new Error('token sin organización');
    if (await tokenProblem(u)) throw new Error('token vencido');
    socket.data.tenantId = u.tenantId;
    socket.data.role = u.role;
    next();
  } catch { next(new Error('unauthorized')); }
});
io.on('connection', socket => {
  socket.join(socket.data.tenantId);
  if (socket.data.role === 'supervisor') socket.join(supervisorsRoom(socket.data.tenantId));
});
app.set('io', io);

// ── Middleware ──
app.use(helmet());
app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(express.json({ limit: '5mb' }));

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, limit: config.loginRateLimit, standardHeaders: true, legacyHeaders: false,
  message: { error: 'Demasiados intentos. Probá de nuevo en unos minutos.' },
});
app.use('/api/auth/login', loginLimiter);
app.use('/api/platform/login', loginLimiter);
app.use('/api', rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false }));

// ── Rutas ──
app.use('/api/auth', require('./routes/auth'));
app.use('/api/users', require('./routes/users'));
app.use('/api/sessions', require('./routes/sessions'));
app.use('/api/breaks', require('./routes/breaks'));
app.use('/api/schedules', require('./routes/schedules'));
app.use('/api/planned', require('./routes/planned'));
app.use('/api/alerts', require('./routes/alerts'));
app.use('/api/coverage', require('./routes/coverage'));
app.use('/api/platform', require('./routes/platform').router);
app.use('/api', require('./routes/tenant').router);

app.get('/health', async (req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true, ts: new Date() }); }
  catch { res.status(503).json({ ok: false }); }
});

app.use((req, res) => res.status(404).json({ error: 'Ruta no encontrada' }));
app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor' });
});

// ── Arranque ──
if (require.main === module) {
  server.listen(config.port, () => {
    console.log(`Break Scheduler API en :${config.port} (${config.isProd ? 'production' : 'development'}, TZ ${config.tz})`);
  });
  const stopJob = require('./jobs/autoAssign').start(io);
  const shutdown = () => { stopJob(); io.close(); server.close(() => pool.end().then(() => process.exit(0))); };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = { app, server };
