// Runner de migraciones mínimo + bootstrap del primer tenant/supervisor desde variables de entorno.
const fs = require('fs');
const path = require('path');
const bcrypt = require('bcryptjs');
const config = require('../src/config');
const { pool } = require('../src/db');
const { PLATFORM_MIN_PWD } = require('../src/lib/passwords');

const dir = path.join(__dirname, '..', 'migrations');

async function waitForDb(retries = 30) {
  for (let i = 0; i < retries; i++) {
    try { await pool.query('SELECT 1'); return; } catch { await new Promise(r => setTimeout(r, 1000)); }
  }
  throw new Error('No se pudo conectar a PostgreSQL');
}

async function main() {
  await waitForDb();
  await pool.query(`CREATE TABLE IF NOT EXISTS schema_migrations (
    name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW())`);

  const files = fs.readdirSync(dir).filter(f => f.endsWith('.sql')).sort();
  for (const f of files) {
    const done = await pool.query('SELECT 1 FROM schema_migrations WHERE name=$1', [f]);
    if (done.rowCount) continue;
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(fs.readFileSync(path.join(dir, f), 'utf8'));
      await client.query('INSERT INTO schema_migrations(name) VALUES($1)', [f]);
      await client.query('COMMIT');
      console.log('Migración aplicada:', f);
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally { client.release(); }
  }

  // Bootstrap: solo si no existe ningún tenant
  const t = await pool.query('SELECT 1 FROM tenants LIMIT 1');
  if (!t.rowCount) {
    const name = process.env.BOOTSTRAP_TENANT_NAME || 'Demo';
    const slug = process.env.BOOTSTRAP_TENANT_SLUG || 'demo';
    const dni = process.env.BOOTSTRAP_ADMIN_DNI || 'admin';
    const pwd = process.env.BOOTSTRAP_ADMIN_PASSWORD;
    if (!pwd || (config.isProd && pwd.includes('cambiar_esto'))) {
      throw new Error('Definí BOOTSTRAP_ADMIN_PASSWORD (distinto del ejemplo) para el primer arranque');
    }
    const { rows: [tn] } = await pool.query(
      'INSERT INTO tenants(name, slug) VALUES($1,$2) RETURNING id', [name, slug]);
    const { rows: [cp] } = await pool.query(
      'INSERT INTO campaigns(tenant_id, name) VALUES($1,$2) RETURNING id', [tn.id, 'General']);
    const hash = await bcrypt.hash(pwd, config.bcryptCost);
    await pool.query(
      `INSERT INTO users(tenant_id, campaign_id, dni, name, password_hash, role)
       VALUES($1,$2,$3,'Administrador',$4,'supervisor')`, [tn.id, cp.id, dni, hash]);
    console.log(`Bootstrap listo: tenant "${slug}", supervisor "${dni}"`);
  }

  // Bootstrap del administrador de la plataforma (panel de clientes): solo si no hay ninguno y está configurado
  const pa = await pool.query('SELECT 1 FROM platform_admins LIMIT 1');
  const paPwd = process.env.PLATFORM_ADMIN_PASSWORD;
  if (!pa.rowCount && paPwd) {
    if (paPwd.length < PLATFORM_MIN_PWD || (config.isProd && paPwd.includes('cambiar_esto'))) {
      throw new Error('PLATFORM_ADMIN_PASSWORD debe tener al menos 10 caracteres y no ser el valor de ejemplo');
    }
    const user = (process.env.PLATFORM_ADMIN_USER || 'admin').trim().toLowerCase();
    await pool.query(
      `INSERT INTO platform_admins(username, name, password_hash) VALUES($1,'Administrador de plataforma',$2)`,
      [user, await bcrypt.hash(paPwd, config.bcryptCost)]);
    console.log(`Administrador de plataforma creado: "${user}"`);
  } else if (!pa.rowCount) {
    console.log('Sin administrador de plataforma: definí PLATFORM_ADMIN_PASSWORD para dar de alta clientes desde el panel');
  }
  await pool.end();
}

main().catch(e => { console.error(e); process.exit(1); });
