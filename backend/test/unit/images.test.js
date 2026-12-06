// Pruebas de la validación de logos
const test = require('node:test');
const assert = require('node:assert/strict');
const { sniffImage, parseLogo, logoUrlOf, MAX_LOGO_BYTES } = require('../../src/lib/images');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([1, 0, 0, 0]), Buffer.from('WEBPVP8 ')]);
const dataUrl = (buf, mime = 'image/png') => `data:${mime};base64,${buf.toString('base64')}`;

test('sniffImage: reconoce PNG, JPEG y WebP por sus bytes', () => {
  assert.equal(sniffImage(PNG), 'image/png');
  assert.equal(sniffImage(JPEG), 'image/jpeg');
  assert.equal(sniffImage(WEBP), 'image/webp');
  assert.equal(sniffImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')), null);
  assert.equal(sniffImage(Buffer.from('GIF89a')), null);
});

test('parseLogo: el tipo sale de los bytes (no del data URL), con tope de tamaño', () => {
  assert.deepEqual(parseLogo(dataUrl(PNG, 'image/jpeg')).type, 'image/png');
  assert.match(parseLogo(dataUrl(Buffer.from('<svg/>'), 'image/png')).error, /PNG, JPEG o WebP/);
  assert.match(parseLogo(dataUrl(Buffer.concat([PNG, Buffer.alloc(MAX_LOGO_BYTES)]))).error, /500 KB/);
  assert.match(parseLogo('no es data url').error, /data URL/);
  assert.match(parseLogo(undefined).error, /data URL/);
  assert.match(parseLogo('data:image/png;base64,').error, /data URL|vacía/);
});

test('logoUrlOf: versionada por fecha, null sin logo', () => {
  const at = new Date('2026-12-06T16:00:00Z');
  assert.equal(logoUrlOf({ id: 't1', logo_updated_at: at }), `/api/logos/t1?v=${at.getTime()}`);
  assert.equal(logoUrlOf({ id: 't1', logo_updated_at: null }), null);
});
