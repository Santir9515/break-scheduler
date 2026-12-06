// Cliente (tenant) según el dominio: cada cliente entra por <slug>.<dominio base>;
// el dominio base sigue siendo del cliente original y admin.<dominio base> es el panel de la plataforma.

const PLATFORM_LABEL = 'admin';
// Subdominios que nunca pueden ser un cliente
const RESERVED = new Set([PLATFORM_LABEL, 'www', 'api', 'app', 'mail', 'static', 'cdn', 'status']);
const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,48}[a-z0-9])?$/;

// Nombre del host sin puerto y en minúsculas ("Claro.Breaks.com:443" → "claro.breaks.com")
const hostnameOf = host => String(host || '').trim().toLowerCase().replace(/:\d+$/, '').replace(/\.$/, '');

// { kind: 'base' | 'platform' | 'tenant' | 'other', slug? }
const classifyHost = (host, baseDomain) => {
  const h = hostnameOf(host);
  const base = hostnameOf(baseDomain);
  if (!h || !base || h === base) return { kind: 'base' };
  if (!h.endsWith(`.${base}`)) return { kind: 'other' };
  const label = h.slice(0, -(base.length + 1));
  if (label.includes('.')) return { kind: 'other' }; // un solo nivel de subdominio
  if (label === PLATFORM_LABEL) return { kind: 'platform' };
  if (RESERVED.has(label) || !SLUG_RE.test(label)) return { kind: 'other' };
  return { kind: 'tenant', slug: label };
};

// Motivo por el que un identificador no sirve como subdominio de cliente, o null
const slugProblem = slug => {
  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) {
    return 'El identificador solo puede tener minúsculas, números y guiones (sin guion al principio o al final), hasta 50 caracteres';
  }
  if (RESERVED.has(slug)) return `"${slug}" está reservado`;
  return null;
};

// ¿El origen (https://x.dominio) es el dominio base o uno de sus subdominios? (para CORS)
const isOwnOrigin = (origin, baseDomain) => {
  try {
    const { hostname, protocol } = new URL(origin);
    if (!/^https?:$/.test(protocol)) return false;
    return classifyHost(hostname, baseDomain).kind !== 'other';
  } catch { return false; }
};

module.exports = { classifyHost, slugProblem, isOwnOrigin, hostnameOf, PLATFORM_LABEL, RESERVED };
