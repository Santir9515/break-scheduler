// Validación de logos: el tipo se reconoce por los primeros bytes, no por lo que diga el navegador.
// SVG no se acepta (puede llevar scripts).
const MAX_LOGO_BYTES = 500 * 1024;

const sniffImage = buf => {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('latin1') === 'RIFF' && buf.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
};

// "data:image/png;base64,...." → { buf, type } o { error }
const parseLogo = dataUrl => {
  const m = /^data:[\w/+.-]*;base64,([A-Za-z0-9+/=\s]+)$/.exec(typeof dataUrl === 'string' ? dataUrl : '');
  if (!m) return { error: 'Mandá la imagen como data URL en base64' };
  const buf = Buffer.from(m[1], 'base64');
  if (!buf.length) return { error: 'La imagen está vacía' };
  if (buf.length > MAX_LOGO_BYTES) return { error: 'El logo no puede pesar más de 500 KB' };
  const type = sniffImage(buf);
  if (!type) return { error: 'El logo tiene que ser PNG, JPEG o WebP' };
  return { buf, type };
};

// Dirección pública del logo; cambia con cada versión, así el navegador puede guardarlo en caché para siempre
const logoUrlOf = t => t.logo_updated_at ? `/api/logos/${t.id}?v=${t.logo_updated_at.getTime()}` : null;

module.exports = { MAX_LOGO_BYTES, sniffImage, parseLogo, logoUrlOf };
