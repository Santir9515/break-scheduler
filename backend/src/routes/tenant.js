// Qué cliente corresponde al dominio por el que se entra, y permiso de certificados para Caddy
const router = require('express').Router();
const { query } = require('../db');
const config = require('../config');
const { handle } = require('../middleware/handle');
const { classifyHost } = require('../lib/tenantHost');
const { logoUrlOf } = require('../lib/images');

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Slug del cliente para un pedido: el subdominio manda; en el dominio base (o entrando por IP / en desarrollo)
// vale el que mande el cliente o el original. En admin.<dominio> no hay cliente (null).
const tenantSlugFor = (req, bodySlug) => {
  const c = classifyHost(req.hostname, config.baseDomain);
  if (c.kind === 'tenant') return c.slug;
  if (c.kind === 'platform') return null;
  return (typeof bodySlug === 'string' && bodySlug) || config.defaultTenantSlug;
};

const activeTenant = async slug => slug
  ? (await query('SELECT id, name, slug, logo_updated_at FROM tenants WHERE slug=$1 AND active=true', [slug])).rows[0]
  : null;

// GET /api/tenant → { kind: 'platform' } | { kind: 'tenant', slug, name, logoUrl (null si no tiene) }
router.get('/tenant', handle(async (req, res) => {
  if (classifyHost(req.hostname, config.baseDomain).kind === 'platform') return res.json({ kind: 'platform' });
  const t = await activeTenant(tenantSlugFor(req));
  if (!t) return res.status(404).json({ error: 'Organización no encontrada o inactiva' });
  res.json({ kind: 'tenant', slug: t.slug, name: t.name, logoUrl: logoUrlOf(t) });
}, 'Error al identificar la organización'));

// GET /api/logos/:tenantId?v=... — público (se ve en el login). La URL cambia con cada logo nuevo,
// así que se puede guardar en caché sin vencimiento.
router.get('/logos/:id', handle(async (req, res) => {
  if (!UUID_RE.test(req.params.id)) return res.status(404).end();
  const { rows: [t] } = await query('SELECT logo, logo_type FROM tenants WHERE id=$1 AND logo IS NOT NULL', [req.params.id]);
  if (!t) return res.status(404).end();
  res.set('Cache-Control', 'public, max-age=31536000, immutable');
  res.set('Content-Security-Policy', "default-src 'none'");
  // helmet pone same-origin; same-site deja mostrarlo desde otro puerto o subdominio del mismo dominio
  // (en desarrollo la API está en otro puerto; el panel admin.<dominio> muestra logos de los clientes)
  res.set('Cross-Origin-Resource-Policy', 'same-site');
  res.type(t.logo_type).send(t.logo);
}, 'Error al obtener el logo'));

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
