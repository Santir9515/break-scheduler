const { Pool, types } = require('pg');
const config = require('./config');

// DATE (oid 1082) como string 'YYYY-MM-DD' — evita corrimientos por zona horaria
types.setTypeParser(1082, v => v);
// TIME (oid 1083) como 'HH:MM:SS'; el cliente recorta a HH:MM

const pool = new Pool({ ...config.db, max: 20 });
pool.on('error', err => console.error('PostgreSQL pool error:', err));

const query = (text, params) => pool.query(text, params);
const getClient = () => pool.connect();

// Ejecuta fn(client) dentro de una transacción
const withTx = async fn => {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const out = await fn(client);
    await client.query('COMMIT');
    return out;
  } catch (e) {
    await client.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    client.release();
  }
};

module.exports = { query, getClient, withTx, pool };
