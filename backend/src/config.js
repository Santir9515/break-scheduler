require('dotenv').config();

const isProd = process.env.NODE_ENV === 'production';

const config = {
  isProd,
  port: parseInt(process.env.PORT || '3001', 10),
  tz: process.env.TZ || 'America/Argentina/Buenos_Aires',
  jwtSecret: process.env.JWT_SECRET || '',
  bcryptCost: parseInt(process.env.BCRYPT_COST || '10', 10),
  frontendUrls: (process.env.FRONTEND_URL || 'http://localhost:5173')
    .split(',').map(s => s.trim()).filter(Boolean),
  defaultAdvisorPassword: process.env.DEFAULT_ADVISOR_PASSWORD || '',
  assignDelayMins: parseInt(process.env.ASSIGN_DELAY_MINS || '30', 10),
  // Intentos de login por IP cada 15 min (clientes y panel juntos). Las pruebas de punta a punta lo suben.
  loginRateLimit: parseInt(process.env.LOGIN_RATE_LIMIT || '20', 10),
  // Dominio base: el cliente original entra por acá; los demás por <slug>.<dominio base>
  baseDomain: (process.env.BASE_DOMAIN || 'localhost').trim().toLowerCase(),
  defaultTenantSlug: process.env.BOOTSTRAP_TENANT_SLUG || 'demo',
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    database: process.env.DB_NAME || 'breakscheduler',
    user: process.env.DB_USER || 'bsched',
    password: process.env.DB_PASSWORD || '',
  },
};

if (isProd && (config.jwtSecret.length < 32 || config.jwtSecret.includes('cambiar_esto'))) {
  console.error('FATAL: JWT_SECRET debe tener al menos 32 caracteres y no ser el valor de ejemplo.');
  process.exit(1);
}
if (!isProd && !config.jwtSecret) config.jwtSecret = 'dev_only_secret_not_for_production_0123456789';

module.exports = config;
