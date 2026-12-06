// Qué cliente corresponde al dominio por el que se entra, y permiso de certificados para Caddy
const router = require('express').Router();
const { query } = require('../db');
const config = require('../config');
const { handle } = require('../middleware/handle');
const { classifyHost } = require('../lib/tenantHost');

// Slug del cliente para un pedido: el subdominio manda; en el dominio base (o entrando por IP / en desarrollo)
// vale el que mande el cliente o el original. En admin.<dominio> no hay cliente (null).
const tenantSlugFor = (req, bodySlug) => {
  const c = classifyHost(req.hostname, config.baseDomain);
  if (c.kind === 'tenant') return c.slug;
  if (c.kind === 'platform') return null;
  return (typeof bodySlug === 'string' && bodySlug) || config.defaultTenantSlug;
};

const activeTenant = async slug => slug
  ? (await query('SELECT id, name, slug FROM tenants WHERE slug=$1 AND active=true', [slug])).rows[0]
  : null;

// GET /api/tenant → { kind: 'platform' } | { kind: 'tenant', slug, name }
router.get('/tenant', handle(async (req, res) => {
  if (classifyHost(req.hostname, config.baseDomain).kind === 'platform') return res.json({ kind: 'platform' });
  const t = await activeTenant(tenantSlugFor(req));
  if (!t) return res.status(404).json({ error: 'Organización no encontrada o inactiva' });
  res.json({ kind: 'tenant', slug: t.slug, name: t.name });
}, 'Error al identificar la organización'));

// GET /api/tls-check?domain=x — Caddy pregunta antes de pedir un certificado bajo demanda.
// Solo se aprueban el dominio base, el panel y los subdominios de clientes activos.
router.get('/tls-check', handle(async (req, res) => {
  const c = classifyHost(req.query.domain, config.baseDomain);
  const ok = c.kind === 'base' && req.query.domain
    || c.kind === 'platform'
    || (c.kind === 'tenant' && !!(await activeTenant(c.slug)));
  res.status(ok ? 200 : 404).end();
}, 'Error al verificar el dominio'));

module.exports = { router, tenantSlugFor, activeTenant };
