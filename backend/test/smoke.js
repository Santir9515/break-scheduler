// Prueba end-to-end contra una API levantada (BASE=http://localhost:3001 ADMIN_PWD=...)
// Uso: BASE=http://localhost:3055 SLUG=demo ADMIN_PWD='...' node test/smoke.js
const BASE = process.env.BASE || 'http://localhost:3001';
const SLUG = process.env.SLUG || 'demo';
const ADMIN_PWD = process.env.ADMIN_PWD;
const PLATFORM_PWD = process.env.PLATFORM_PWD; // PLATFORM_ADMIN_PASSWORD de la API (sin esto se saltea esa parte)
const DAYS = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log('  ✗', m)); if (c) console.log('  ✓', m); };
// host: simula entrar por otro dominio (Caddy manda el original en X-Forwarded-Host)
const call = async (method, path, token, body, host) => {
  const r = await fetch(BASE + path, {
    method, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(host ? { 'X-Forwarded-Host': host } : {}) },
    body: body ? JSON.stringify(body) : undefined });
  let data = null; try { data = await r.json(); } catch {}
  return { status: r.status, data };
};
// Primer ingreso de un asesor de la carga masiva: cambia la contraseña inicial y devuelve el token nuevo
const firstLogin = async (dni, pwd = 'claro123') => {
  const r1 = await call('POST', '/api/auth/login', null, { dni, password: pwd, tenantSlug: SLUG });
  const r2 = await call('POST', '/api/auth/change-password', r1.data.token, { currentPassword: pwd, newPassword: `Nueva-${dni}` });
  return { login: r1, token: r2.data.token, user: r2.data.user };
};
const { io: ioClient } = require('socket.io-client');
// Socket autenticado; espera a que conecte (o falla con el motivo)
const connectSocket = token => new Promise((resolve, reject) => {
  const sk = ioClient(BASE, { auth: { token }, transports: ['websocket'], reconnection: false });
  sk.on('connect', () => resolve(sk));
  sk.on('connect_error', e => { sk.close(); reject(e); });
});
// Primer evento `ev` recibido en `ms` milisegundos, o null
const nextEvent = (sk, ev, ms = 4000) => new Promise(resolve => {
  const t = setTimeout(() => { sk.off(ev, on); resolve(null); }, ms);
  const on = data => { clearTimeout(t); resolve(data); };
  sk.once(ev, on);
});
const hhmm = m => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const nowAR = () => new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' }));

(async () => {
  console.log('Auth');
  let r = await call('POST', '/api/auth/login', null, { dni: 'admin', password: 'mala', tenantSlug: SLUG });
  ok(r.status === 401, 'login con clave incorrecta → 401');
  r = await call('POST', '/api/auth/login', null, { dni: 'admin', password: ADMIN_PWD, tenantSlug: SLUG });
  ok(r.status === 200 && r.data.token, 'login supervisor');
  const sup = r.data.token;
  ok(r.data.user.tenantId && r.data.user.role === 'supervisor', 'user trae tenantId y role');

  console.log('Carga masiva');
  const now = nowAR(); const today = DAYS[now.getDay()];
  const adv = Array.from({ length: 6 }, (_, i) => ({ dni: `T${100 + i}`, name: `Asesor ${i}`, email: `a${i}@x.com`, supervisorName: 'Sup A' }));
  adv.push({ dni: 'T100', name: 'Duplicado' }); // duplicado en el mismo lote
  r = await call('POST', '/api/users/bulk', sup, { advisors: adv });
  ok(r.status === 200 && r.data.created === 6, `bulk crea 6 (dedupe de legajo repetido): ${JSON.stringify(r.data)}`);

  const schedules = [];
  for (const a of adv.slice(0, 6)) for (const d of DAYS) schedules.push(
    d === 'domingo' && a.dni === 'T105' ? { dni: a.dni, dayName: d, isOff: true } : { dni: a.dni, dayName: d, isOff: false, startTime: '09:00', endTime: '18:00' });
  r = await call('POST', '/api/schedules/weekly/bulk-by-dni', sup, { schedules });
  ok(r.status === 200 && r.data.count === 42, 'weekly bulk-by-dni 42 filas');
  r = await call('POST', '/api/schedules/weekly/bulk-by-dni', sup, { schedules: [{ dni: 'T100', dayName: 'funday', isOff: false, startTime: '09:00', endTime: '18:00' }] });
  ok(r.status === 400, 'día inválido rechazado');

  const required = {};
  for (const d of DAYS) { required[d] = {}; for (let i = 0; i < 48; i++) required[d][`${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`] = (i >= 18 && i < 36) ? 4 : 0; }
  r = await call('POST', '/api/schedules/required/bulk', sup, { required });
  ok(r.status === 200 && r.data.count === 336, 'required bulk 336');
  r = await call('GET', '/api/schedules/required', sup);
  ok(r.data[today]?.['10:00'] === 4, 'required GET agrupado por día');
  r = await call('GET', '/api/schedules/weekly', sup);
  ok(r.data.T100?.[today]?.start === '09:00' && r.data.T105?.domingo === 'OFF', 'weekly GET por legajo con OFF');

  console.log('Permisos');
  r = await call('POST', '/api/auth/login', null, { dni: 'T100', password: 'claro123', tenantSlug: SLUG });
  ok(r.status === 200, 'login asesor con DEFAULT_ADVISOR_PASSWORD');
  ok(r.data.todaySchedule?.start === '09:00' && r.data.user.startTime === '09:00', 'login devuelve jornada de hoy');

  console.log('Cambio de contraseña en el primer ingreso');
  ok(r.data.user.mustChangePassword === true, 'asesor de la carga masiva debe cambiar la contraseña');
  const t0 = r.data.token;
  r = await call('GET', '/api/sessions/me', t0);
  ok(r.status === 403 && r.data?.code === 'PASSWORD_CHANGE_REQUIRED', 'sin cambiarla no puede operar (403)');
  r = await call('GET', '/api/auth/me', t0);
  ok(r.status === 200 && r.data.mustChangePassword === true, '/me sí responde e informa el cambio pendiente');
  r = await call('POST', '/api/auth/change-password', t0, { currentPassword: 'mala', newPassword: 'Nueva-T100' });
  ok(r.status === 400 && /actual/.test(r.data.error), 'contraseña actual incorrecta → 400');
  r = await call('POST', '/api/auth/change-password', t0, { currentPassword: 'claro123', newPassword: 'claro123' });
  ok(r.status === 400, 'la nueva no puede ser igual a la actual');
  r = await call('POST', '/api/auth/change-password', t0, { currentPassword: 'claro123', newPassword: 'Nueva-T100' });
  ok(r.status === 200 && r.data.token && r.data.user.mustChangePassword === false, 'cambio de contraseña ok');
  const a1 = r.data.token, a1id = r.data.user.id;
  r = await call('POST', '/api/auth/login', null, { dni: 'T100', password: 'claro123', tenantSlug: SLUG });
  ok(r.status === 401, 'la contraseña inicial ya no sirve');
  r = await call('POST', '/api/auth/login', null, { dni: 'T100', password: 'Nueva-T100', tenantSlug: SLUG });
  ok(r.status === 200 && r.data.user.mustChangePassword === false, 'entra con la nueva, sin pedir cambio');
  r = await call('GET', '/api/users', a1); ok(r.status === 403, 'asesor no lista usuarios');
  r = await call('GET', '/api/schedules/weekly', a1); ok(r.status === 403, 'asesor no ve jornadas de todos');
  r = await call('POST', '/api/schedules/required/bulk', a1, { required }); ok(r.status === 403, 'asesor no carga requerido');

  console.log('Planificación día siguiente');
  const tmr = new Date(now.getTime() + 864e5); const tdate = tmr.toISOString().slice(0, 10);
  r = await call('POST', '/api/planned/generate', sup, { date: tdate });
  const genTotal = r.data.total;
  ok(r.status === 200 && genTotal >= 5, `generate planificó ${genTotal}`);
  r = await call('GET', `/api/planned?date=${tdate}`, sup);
  ok(r.data.breaks.length === genTotal && r.data.breaks[0].name, 'GET planned con nombre y horarios');
  const pb = r.data.breaks[0];
  r = await call('PUT', `/api/planned/${pb.id}`, sup, { breakStart: '13:30', lunchMins: 45 });
  ok(r.status === 200 && r.data.break_end.startsWith('14:15'), 'ajuste manual recalcula fin');
  r = await call('PUT', `/api/planned/${pb.id}`, sup, { breakStart: '25:99', lunchMins: 45 });
  ok(r.status === 400, 'hora inválida rechazada');
  r = await call('POST', '/api/planned/generate', sup, { date: tdate });
  r = await call('GET', `/api/planned?date=${tdate}`, sup);
  ok(r.data.breaks.length === genTotal, 'regenerar reemplaza (sin duplicar)');

  console.log('Sesiones y breaks de hoy');
  r = await call('POST', '/api/planned/generate', sup, { date: now.toISOString().slice(0, 10).replace(/.*/, () => { const p = nowAR(); return `${p.getFullYear()}-${String(p.getMonth() + 1).padStart(2, '0')}-${String(p.getDate()).padStart(2, '0')}`; }) });
  ok(r.status === 200, 'planificado también para hoy');
  r = await call('POST', '/api/sessions', a1, { actualStart: '09:00', actualEnd: '18:00', plannedStart: '09:00', plannedEnd: '18:00' });
  ok(r.status === 201 && r.data.lunch_mins === 45, 'sesión con almuerzo 45 min');
  const s1 = r.data.id;
  r = await call('GET', '/api/sessions/me', a1);
  ok(r.data?.break_start, 'jornada igual a la planificada → break planificado confirmado');
  const planned1 = r.data.break_start;

  const fl = await firstLogin('T101');
  const a2 = fl.token, a2id = fl.user.id;
  // Turno de 9 h que empezó hace 1 h: su ventana de almuerzo sigue abierta a cualquier hora del día
  const nowMin = nowAR().getHours() * 60 + nowAR().getMinutes();
  const t2 = (Math.floor(nowMin / 30) * 30 - 60 + 1440) % 1440;
  r = await call('POST', '/api/sessions', a2, { actualStart: hhmm(t2), actualEnd: hhmm((t2 + 540) % 1440) });
  ok(r.status === 201, 'sesión con horario distinto al plan');
  const s2 = r.data.id;
  r = await call('POST', '/api/sessions', a2, { actualStart: 'xx', actualEnd: '19:00' });
  ok(r.status === 400, 'hora inválida en sesión → 400');
  r = await call('POST', `/api/breaks/assign/${s1}`, a2); ok(r.status === 403, 'asesor no asigna break de otro');
  r = await call('POST', `/api/breaks/assign/${s2}`, a2);
  ok(r.status === 200 && r.data.break_start, 'asesor asigna su propio break');
  const b2 = r.data.break_start;
  r = await call('POST', `/api/breaks/assign/${s2}`, a2);
  ok(r.data.break_start === b2 && r.data.reassigned === false, 'asignar de nuevo es idempotente (no pisa)');
  await new Promise(r => setTimeout(r, 100));

  r = await call('GET', '/api/sessions', sup);
  ok(r.data.length === 2 && r.data[0].dni && r.data[0].break_start !== undefined, 'supervisor ve sesiones activas con datos de break');
  r = await call('POST', `/api/breaks/assign/${s2}`, sup);
  ok(r.status === 200 && r.data.reassigned === true, 'supervisor reasigna (force)');

  console.log('Logout y reasignación');
  r = await call('DELETE', `/api/sessions/${s2}`, a1); ok(r.status === 404, 'asesor no cierra sesión ajena');
  r = await call('DELETE', `/api/sessions/${s2}`, a2); ok(r.status === 200, 'asesor cierra su propia sesión (antes daba 403)');
  ok(r.data.reassignment === undefined, 'al asesor no le llega el aviso con nombres de otros');
  r = await call('GET', '/api/sessions/me', a2); ok(r.data === null, 'sesión cerrada ya no figura activa');
  r = await call('GET', '/api/sessions', sup); ok(r.data.length === 1, 'queda 1 sesión activa');

  // Entra cuando ya pasó toda su ventana de almuerzo (turno de 00:00 hasta ahora): no se asigna un horario vencido
  if (nowMin >= 360) {
    r = await call('POST', '/api/sessions', a2, { actualStart: '00:00', actualEnd: hhmm(Math.floor(nowMin / 30) * 30) });
    const sLate = r.data.id;
    r = await call('POST', `/api/breaks/assign/${sLate}`, a2);
    ok(r.status === 409 && r.data.code === 'BREAK_WINDOW_PASSED', 'ventana de almuerzo vencida → 409, sin break en el pasado');
    r = await call('GET', '/api/sessions/me', a2);
    ok(r.data.break_start === null && r.data.break_missed_at, 'la sesión queda marcada sin horario de break');
    r = await call('POST', `/api/breaks/assign/${sLate}`, sup);
    ok(r.status === 409, 'tampoco lo asigna el supervisor');
    await call('DELETE', `/api/sessions/${sLate}`, a2);
  } else console.log('  (antes de las 06:00: se saltea la prueba de ventana vencida)');

  console.log('Usuarios');
  r = await call('POST', '/api/users', sup, { dni: 'T900', name: 'Nuevo', password: '123' }); ok(r.status === 400, 'contraseña corta rechazada');
  r = await call('POST', '/api/users', sup, { dni: 'T900', name: 'Nuevo', password: 'secreta1' }); ok(r.status === 201, 'alta de asesor');
  const t900 = r.data.id;
  r = await call('POST', '/api/users', sup, { dni: 'T900', name: 'Nuevo', password: 'secreta1' }); ok(r.status === 409, 'legajo repetido → 409');
  r = await call('POST', '/api/auth/login', null, { dni: 'T900', password: 'secreta1', tenantSlug: SLUG });
  ok(r.data.user?.mustChangePassword === true, 'el alta manual también obliga a cambiar la contraseña');
  const t900inicial = r.data.token;
  const t900tok = (await call('POST', '/api/auth/change-password', t900inicial, { currentPassword: 'secreta1', newPassword: 'Propia-900' })).data.token;
  r = await call('GET', '/api/sessions/me', t900tok); ok(r.status === 200, 'después del cambio opera normalmente');
  r = await call('GET', '/api/auth/me', t900inicial); ok(r.status === 401, 'el token anterior al cambio de contraseña deja de servir');
  r = await call('PUT', `/api/users/${t900}`, sup, { password: 'blanqueo1' }); ok(r.status === 200, 'el supervisor blanquea la contraseña');
  r = await call('GET', '/api/sessions/me', t900tok); ok(r.status === 401, 'el blanqueo corta la sesión abierta');
  r = await call('POST', '/api/auth/login', null, { dni: 'T900', password: 'blanqueo1', tenantSlug: SLUG });
  ok(r.data.user?.mustChangePassword === true, 'el blanqueo vuelve a obligar el cambio');
  const t900b = r.data.token;
  r = await call('DELETE', `/api/users/${t900}`, sup); ok(r.status === 200, 'baja del asesor');
  r = await call('GET', '/api/auth/me', t900b); ok(r.status === 401, 'la baja corta la sesión abierta');
  await call('POST', '/api/users', sup, { dni: '30999888', name: 'Con DNI', password: 'inicial1' });
  r = await call('POST', '/api/auth/login', null, { dni: '30999888', password: 'inicial1', tenantSlug: SLUG });
  r = await call('POST', '/api/auth/change-password', r.data.token, { currentPassword: 'inicial1', newPassword: '30999888' });
  ok(r.status === 400 && /legajo/.test(r.data.error), 'la nueva no puede ser el legajo / DNI');
  const supId = (await call('GET', '/api/auth/me', sup)).data.id;
  r = await call('DELETE', `/api/users/${supId}`, sup); ok(r.status === 400, 'no se puede borrar a sí mismo');
  r = await call('GET', '/api/users', sup); ok(r.data.every(u => u.supervisor !== undefined), 'users incluye alias supervisor');

  if (PLATFORM_PWD) {
    console.log('Plataforma: alta de clientes y subdominios');
    const D = process.env.BASE_DOMAIN || 'localhost';
    r = await call('POST', '/api/platform/login', null, { username: 'admin', password: 'mala-clave' });
    ok(r.status === 401, 'login de plataforma con clave incorrecta → 401');
    r = await call('POST', '/api/platform/login', null, { username: 'admin', password: PLATFORM_PWD });
    ok(r.status === 200 && r.data.token, 'login de plataforma');
    const pt = r.data.token;
    r = await call('GET', '/api/platform/tenants', sup); ok(r.status === 401, 'un supervisor no entra al panel');
    r = await call('GET', '/api/users', pt); ok(r.status === 401, 'el token de plataforma no sirve en un cliente');
    r = await call('GET', '/api/platform/tenants', pt);
    ok(r.status === 200 && r.data.some(t => t.slug === SLUG && t.isDefault && t.advisors > 0), 'lista clientes con conteos');

    r = await call('POST', '/api/platform/tenants', pt, { name: 'X', slug: 'Mal Slug', adminDni: 's1', adminPassword: 'inicial1' });
    ok(r.status === 400, 'identificador inválido → 400');
    r = await call('POST', '/api/platform/tenants', pt, { name: 'X', slug: 'admin', adminDni: 's1', adminPassword: 'inicial1' });
    ok(r.status === 400 && /reservado/.test(r.data.error), 'identificador reservado → 400');
    const nuevo = { name: 'Cliente Dos', slug: 'cliente2', adminDni: 'sup2', adminName: 'Sofi Dos', adminPassword: 'inicial1' };
    r = await call('POST', '/api/platform/tenants', pt, nuevo);
    ok(r.status === 201 && r.data.url === `https://cliente2.${D}`, 'alta de cliente con su subdominio');
    const c2 = r.data.id;
    r = await call('POST', '/api/platform/tenants', pt, nuevo); ok(r.status === 409, 'identificador repetido → 409');

    // Logo del cliente (PNG mínimo válido de 1×1)
    const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==';
    r = await call('GET', '/api/tenant', null, null, `cliente2.${D}`); ok(r.data.logoUrl === null, 'cliente sin logo: logoUrl null');
    r = await call('PUT', `/api/platform/tenants/${c2}/logo`, pt, { dataUrl: `data:image/svg+xml;base64,${Buffer.from('<svg/>').toString('base64')}` });
    ok(r.status === 400, 'logo SVG rechazado');
    r = await call('PUT', `/api/platform/tenants/${c2}/logo`, sup, { dataUrl: `data:image/png;base64,${PNG}` });
    ok(r.status === 401, 'un supervisor no cambia logos');
    r = await call('PUT', `/api/platform/tenants/${c2}/logo`, pt, { dataUrl: `data:image/png;base64,${PNG}` });
    ok(r.status === 200 && /^\/api\/logos\//.test(r.data.logoUrl), 'subir logo');
    r = await call('GET', '/api/tenant', null, null, `cliente2.${D}`);
    const logoUrl = r.data.logoUrl;
    ok(!!logoUrl, 'el cliente informa su logo');
    const img = await fetch(BASE + logoUrl);
    const bytes = Buffer.from(await img.arrayBuffer());
    ok(img.status === 200 && img.headers.get('content-type') === 'image/png' && bytes.equals(Buffer.from(PNG, 'base64')), 'el logo se sirve tal cual, con su tipo');
    ok(/immutable/.test(img.headers.get('cache-control')), 'logo con caché larga (URL versionada)');
    ok(img.headers.get('cross-origin-resource-policy') === 'same-site', 'el logo se puede mostrar desde otro subdominio o puerto del mismo sitio');
    r = await call('GET', '/api/platform/tenants', pt); ok(r.data.find(t => t.id === c2)?.logoUrl === logoUrl, 'el panel ve el logo');
    r = await call('DELETE', `/api/platform/tenants/${c2}/logo`, pt); ok(r.status === 200 && r.data.logoUrl === null, 'quitar logo');
    ok((await fetch(BASE + logoUrl)).status === 404, 'sin logo: 404');
    ok((await fetch(BASE + '/api/logos/no-es-uuid')).status === 404, 'id inválido: 404');

    const tls = async d => (await call('GET', `/api/tls-check?domain=${d}`)).status;
    ok(await tls(`cliente2.${D}`) === 200 && await tls(`admin.${D}`) === 200 && await tls(D) === 200, 'certificado: cliente, panel y base aprobados');
    ok(await tls(`noexiste.${D}`) === 404 && await tls('otro.com') === 404 && await tls('') === 404, 'certificado: dominios ajenos rechazados');

    r = await call('GET', '/api/tenant', null, null, `cliente2.${D}`);
    ok(r.data?.kind === 'tenant' && r.data.slug === 'cliente2' && r.data.name === 'Cliente Dos', 'el subdominio identifica al cliente');
    r = await call('GET', '/api/tenant', null, null, D); ok(r.data?.slug === SLUG, 'el dominio base sigue siendo del cliente original');
    r = await call('GET', '/api/tenant', null, null, `admin.${D}`); ok(r.data?.kind === 'platform', 'admin.<dominio> es el panel');
    r = await call('GET', '/api/tenant', null, null, `noexiste.${D}`); ok(r.status === 404, 'subdominio sin cliente → 404');

    r = await call('POST', '/api/auth/login', null, { dni: 'admin', password: ADMIN_PWD, tenantSlug: SLUG }, `cliente2.${D}`);
    ok(r.status === 401, 'en un subdominio manda el subdominio, no el tenantSlug enviado');
    r = await call('POST', '/api/auth/login', null, { dni: 'sup2', password: 'inicial1' }, `admin.${D}`);
    ok(r.status === 400, 'en el panel no se entra como usuario de un cliente');
    r = await call('POST', '/api/auth/login', null, { dni: 'sup2', password: 'inicial1' }, `cliente2.${D}`);
    ok(r.status === 200 && r.data.user.role === 'supervisor' && r.data.user.mustChangePassword, 'el supervisor nuevo entra y debe cambiar la contraseña');
    r = await call('POST', '/api/auth/change-password', r.data.token, { currentPassword: 'inicial1', newPassword: 'Propia-sup2' });
    const s2tok = r.data.token;
    r = await call('GET', '/api/users', s2tok);
    ok(r.status === 200 && r.data.length === 1 && r.data[0].dni === 'sup2', 'el cliente nuevo solo ve sus usuarios');
    r = await call('GET', '/api/sessions', s2tok); ok(r.status === 200 && r.data.length === 0, 'y no ve sesiones de otros clientes');

    r = await call('PATCH', `/api/platform/tenants/${c2}`, pt, { active: false }); ok(r.status === 200 && r.data.active === false, 'desactivar cliente');
    r = await call('GET', '/api/users', s2tok); ok(r.status === 401, 'cliente desactivado: el token abierto deja de servir');
    r = await call('POST', '/api/auth/login', null, { dni: 'sup2', password: 'Propia-sup2' }, `cliente2.${D}`);
    ok(r.status === 401, 'cliente desactivado: no puede entrar');
    ok(await tls(`cliente2.${D}`) === 404, 'cliente desactivado: sin certificado nuevo');
    r = await call('PATCH', `/api/platform/tenants/${c2}`, pt, { active: true }); ok(r.status === 200, 'reactivar cliente');
    r = await call('POST', '/api/auth/login', null, { dni: 'sup2', password: 'Propia-sup2' }, `cliente2.${D}`);
    ok(r.status === 200, 'reactivado: vuelve a entrar');
    r = await call('PATCH', '/api/platform/tenants/no-es-uuid', pt, { active: false }); ok(r.status === 404, 'id inválido → 404');

    console.log('Plataforma: borrar un cliente');
    const def = (await call('GET', '/api/platform/tenants', pt)).data.find(t => t.isDefault);
    r = await call('DELETE', `/api/platform/tenants/${def.id}`, pt, { confirmSlug: def.slug });
    ok(r.status === 400 && /original/.test(r.data.error), 'el cliente original no se puede borrar');
    r = await call('POST', '/api/platform/tenants', pt, { name: 'Para borrar', slug: 'borrar1', adminDni: 'sb', adminPassword: 'inicial1' });
    const del = r.data.id;
    r = await call('POST', '/api/auth/login', null, { dni: 'sb', password: 'inicial1' }, `borrar1.${D}`);
    const delTok = (await call('POST', '/api/auth/change-password', r.data.token, { currentPassword: 'inicial1', newPassword: 'Propia-sb1' })).data.token;
    r = await call('DELETE', `/api/platform/tenants/${del}`, sup, { confirmSlug: 'borrar1' }); ok(r.status === 401, 'un supervisor no borra clientes');
    r = await call('DELETE', `/api/platform/tenants/${del}`, pt, { confirmSlug: 'borrar1' });
    ok(r.status === 400 && /desactiv/.test(r.data.error), 'activo: no se puede borrar');
    await call('PATCH', `/api/platform/tenants/${del}`, pt, { active: false });
    r = await call('DELETE', `/api/platform/tenants/${del}`, pt, { confirmSlug: 'otro' });
    ok(r.status === 400 && /borrar1/.test(r.data.error), 'sin escribir el identificador correcto no se borra');
    r = await call('DELETE', `/api/platform/tenants/${del}`, pt, { confirmSlug: 'borrar1' });
    ok(r.status === 200 && r.data.deleted.slug === 'borrar1' && r.data.deleted.users === 1, 'borrado definitivo con su conteo');
    r = await call('GET', '/api/platform/tenants', pt); ok(!r.data.some(t => t.id === del), 'ya no figura en la lista');
    r = await call('GET', '/api/auth/me', delTok); ok(r.status === 401, 'los tokens de sus usuarios dejan de servir');
    r = await call('GET', '/api/tenant', null, null, `borrar1.${D}`); ok(r.status === 404, 'su subdominio ya no responde');
    r = await call('POST', '/api/platform/tenants', pt, { name: 'Otra vez', slug: 'borrar1', adminDni: 'sb', adminPassword: 'inicial1' });
    ok(r.status === 201, 'el identificador queda libre para reusar');
    r = await call('DELETE', `/api/platform/tenants/${del}`, pt, { confirmSlug: 'borrar1' }); ok(r.status === 404, 'borrar de nuevo → 404');
    r = await call('GET', '/api/users', sup); ok(r.status === 200 && r.data.length > 0, 'el resto de los clientes sigue intacto');

    // Aviso de reasignación por el socket, en un cliente aparte. Escenario determinístico: requerido 1 en
    // todo el día; A y B con el mismo turno (empieza en la próxima media hora, dura 5 h, almuerzo 25 min)
    // y C que entra 2:30 h después del inicio (turno de 3 h). A recibe el primer horario (S+90) y B el
    // siguiente (S+120) para no dejar el intervalo en 0. Al cerrar A, a las S+120 B dejaría a nadie
    // trabajando; desde S+150 está C: B pasa a S+150 (su break empieza en más de 2 h: REASSIGN_LEAD_MINS).
    // Eso tiene que avisarse solo a los supervisores de ese cliente.
    const nowM = nowAR().getHours() * 60 + nowAR().getMinutes();
    const S = Math.floor(nowM / 30) * 30 + 30;
    if (S + 330 >= 1440) {
      console.log('  (después de las 18:00: se saltea el aviso por socket, el turno de prueba cruzaría la medianoche)');
    } else {
      console.log('Aviso de reasignación por el socket');
      const H = `sockets.${D}`;
      await call('POST', '/api/platform/tenants', pt, { name: 'Sockets', slug: 'sockets', adminDni: 'ssup', adminName: 'Sup Sockets', adminPassword: 'inicial1' });
      const first = async (dni, pwd) => {
        const l = await call('POST', '/api/auth/login', null, { dni, password: pwd }, H);
        return (await call('POST', '/api/auth/change-password', l.data.token, { currentPassword: pwd, newPassword: `Propia-${dni}` })).data;
      };
      const ssup = (await first('ssup', 'inicial1')).token;
      const today = DAYS[nowAR().getDay()];
      const req1 = Object.fromEntries(Array.from({ length: 48 }, (_, i) => [hhmm(i * 30), 1]));
      r = await call('POST', '/api/schedules/required/bulk', ssup, { required: { [today]: req1 } });
      ok(r.status === 200, 'requerido 1 en todo el día');
      for (const [dni, name] of [['sa', 'Ana Socket'], ['sb', 'Beto Socket'], ['sc', 'Ceci Socket']]) {
        await call('POST', '/api/users', ssup, { dni, name, password: 'inicial1' });
      }
      const A = await first('sa', 'inicial1'), B = await first('sb', 'inicial1');
      const turno = { actualStart: hhmm(S), actualEnd: hhmm(S + 300) };
      const sA = (await call('POST', '/api/sessions', A.token, turno)).data.id;
      const bA = (await call('POST', `/api/breaks/assign/${sA}`, A.token)).data.break_start?.slice(0, 5);
      const sB = (await call('POST', '/api/sessions', B.token, turno)).data.id;
      const bB = (await call('POST', `/api/breaks/assign/${sB}`, B.token)).data.break_start?.slice(0, 5);
      ok(bA === hhmm(S + 90) && bB === hhmm(S + 120), `breaks iniciales A ${bA}, B ${bB} (esperado ${hhmm(S + 90)} y ${hhmm(S + 120)})`);
      const C = await first('sc', 'inicial1');
      r = await call('POST', '/api/sessions', C.token, { actualStart: hhmm(S + 150), actualEnd: hhmm(S + 330) });
      ok(r.status === 201, `C entra con turno desde ${hhmm(S + 150)}`);

      const supSk = await connectSocket(ssup);
      const advSk = await connectSocket(B.token);
      const otherSupSk = await connectSocket(sup); // supervisor de OTRO cliente
      ok(await connectSocket(pt).then(sk => { sk.close(); return false; }, () => true), 'el token del panel no conecta al socket');
      const got = nextEvent(supSk, 'breaks:reassigned');
      const advGot = nextEvent(advSk, 'breaks:reassigned', 1500);
      const otherGot = nextEvent(otherSupSk, 'breaks:reassigned', 1500);
      const advAssigned = nextEvent(advSk, 'break:assigned');
      r = await call('DELETE', `/api/sessions/${sA}`, ssup);
      ok(r.status === 200 && r.data.reassignment?.reason === 'supervisor', 'el supervisor cierra la sesión de A y la respuesta trae el aviso');
      const ev = await got;
      ok(ev?.type === 'reassignment' && ev.reason === 'supervisor' && ev.leaving === 'Ana Socket', 'el supervisor recibe el aviso por el socket');
      ok(ev?.changed?.length === 1 && ev.changed[0].name === 'Beto Socket' && ev.changed[0].breakStart === hhmm(S + 150),
        `el aviso dice que el break de B pasó a ${hhmm(S + 150)}`);
      ok(ev?.id === r.data.reassignment?.id, 'el aviso del socket y el de la respuesta son el mismo (no se duplica)');
      ok((await advAssigned)?.breakStart === hhmm(S + 150), 'el asesor recibe su break nuevo (break:assigned)');
      ok((await advGot) === null, 'el asesor NO recibe el aviso con nombres de otros');
      ok((await otherGot) === null, 'el supervisor de otro cliente NO recibe el aviso');

      // El aviso queda guardado: el supervisor lo ve al entrar aunque no tuviera la pantalla abierta
      r = await call('GET', '/api/alerts', ssup);
      ok(r.status === 200 && r.data.alerts.some(a => a.id === ev.id) && r.data.seenAt === null, 'el aviso queda guardado y sin ver');
      r = await call('GET', '/api/alerts', sup);
      ok(r.status === 200 && !r.data.alerts.some(a => a.id === ev.id), 'otro cliente no ve el aviso guardado');
      r = await call('GET', '/api/alerts', B.token);
      ok(r.status === 403, 'un asesor no puede leer los avisos');
      // Cobertura de las próximas 2 horas (requerido 1 en todo el día): el intervalo actual viene primero
      r = await call('GET', '/api/coverage/upcoming', ssup);
      const ivs = r.data?.campaigns?.[0]?.intervals || [];
      ok(r.status === 200 && ivs.length >= 4 && ivs[0].current && ivs.every(i => i.required === 1),
        `cobertura de las próximas 2 horas (${ivs.length} intervalos)`);
      ok(ivs.every(i => (i.projected < 1) === (i.cupos?.kind === 'deficit') && (i.projected > 1) === (i.cupos?.kind === 'exceso')),
        'cupos según la banda: debajo del 100% déficit, encima del 110% exceso');
      r = await call('GET', '/api/coverage/upcoming', B.token);
      ok(r.status === 403, 'un asesor no puede ver la cobertura');
      r = await call('POST', '/api/alerts/seen', ssup);
      ok(r.status === 200 && Date.parse(r.data.seenAt) >= Date.parse(ev.timestamp), 'marcar como vistos');
      r = await call('GET', '/api/alerts', ssup);
      ok(r.data.seenAt && Date.parse(r.data.seenAt) >= Date.parse(ev.timestamp), 'el visto queda guardado para ese supervisor');

      // Cierre del propio asesor (reason logout): B se va y no hay a quién reasignar → sin aviso
      const none = nextEvent(supSk, 'breaks:reassigned', 1500);
      r = await call('DELETE', `/api/sessions/${sB}`, B.token);
      ok(r.status === 200 && r.data.reassignment === undefined && (await none) === null, 'sin breaks movidos no hay aviso');
      [supSk, advSk, otherSupSk].forEach(sk => sk.close());
    }

    console.log('Plataforma: administradores y contraseñas');
    r = await call('GET', '/api/platform/admins', pt);
    ok(r.status === 200 && r.data.length === 1 && r.data[0].isMe, 'lista de administradores');
    const meId = r.data[0].id;
    r = await call('POST', '/api/platform/admins', pt, { username: 'Ana Ops', name: 'Ana', password: 'inicial-ana-1' });
    ok(r.status === 400, 'usuario inválido → 400');
    r = await call('POST', '/api/platform/admins', pt, { username: 'ana.ops', name: 'Ana', password: 'corta' });
    ok(r.status === 400 && /10/.test(r.data.error), 'contraseña de plataforma: mínimo 10');
    r = await call('POST', '/api/platform/admins', pt, { username: 'ana.ops', name: 'Ana', password: 'inicial-ana-1' });
    ok(r.status === 201 && r.data.mustChangePassword, 'alta de administrador (debe cambiar la contraseña)');
    const anaId = r.data.id;
    r = await call('POST', '/api/platform/admins', pt, { username: 'ana.ops', name: 'Ana', password: 'inicial-ana-1' });
    ok(r.status === 409, 'usuario repetido → 409');
    r = await call('POST', '/api/platform/login', null, { username: 'ana.ops', password: 'inicial-ana-1' });
    ok(r.status === 200 && r.data.admin.mustChangePassword, 'la nueva entra y se le pide el cambio');
    let at = r.data.token;
    r = await call('GET', '/api/platform/tenants', at);
    ok(r.status === 403 && r.data.code === 'PASSWORD_CHANGE_REQUIRED', 'sin cambiarla no opera');
    r = await call('POST', '/api/platform/change-password', at, { currentPassword: 'inicial-ana-1', newPassword: 'ana.ops' });
    ok(r.status === 400, 'la nueva no puede ser el usuario (ni corta)');
    r = await call('POST', '/api/platform/change-password', at, { currentPassword: 'inicial-ana-1', newPassword: 'Ana-propia-2026' });
    ok(r.status === 200 && r.data.admin.mustChangePassword === false, 'cambia su contraseña');
    const viejo = at; at = r.data.token;
    r = await call('GET', '/api/platform/tenants', at); ok(r.status === 200, 'con el token nuevo opera');
    r = await call('GET', '/api/platform/me', viejo); ok(r.status === 401, 'el token anterior al cambio deja de servir');

    r = await call('PATCH', `/api/platform/admins/${meId}`, pt, { active: false }); ok(r.status === 400, 'nadie se desactiva a sí mismo');
    r = await call('PATCH', `/api/platform/admins/${anaId}`, pt, { password: 'blanqueo-ana-1' });
    ok(r.status === 200 && r.data.mustChangePassword, 'blanqueo de otro administrador');
    r = await call('GET', '/api/platform/me', at); ok(r.status === 401, 'el blanqueo corta la sesión abierta');
    r = await call('POST', '/api/platform/login', null, { username: 'ana.ops', password: 'blanqueo-ana-1' });
    at = r.data.token;
    ok(r.data.admin.mustChangePassword === true, 'después del blanqueo debe cambiarla de nuevo');
    r = await call('PATCH', `/api/platform/admins/${anaId}`, pt, { active: false }); ok(r.status === 200 && r.data.active === false, 'desactivar administrador');
    r = await call('GET', '/api/platform/me', at); ok(r.status === 401, 'desactivado: su token deja de servir');
    r = await call('POST', '/api/platform/login', null, { username: 'ana.ops', password: 'blanqueo-ana-1' }); ok(r.status === 401, 'desactivado: no entra');

    r = await call('POST', '/api/platform/change-password', pt, { currentPassword: 'mala', newPassword: 'Otra-clave-plataforma' });
    ok(r.status === 400 && /actual/.test(r.data.error), 'cambio propio con la actual incorrecta → 400');
    r = await call('POST', '/api/platform/change-password', pt, { currentPassword: PLATFORM_PWD, newPassword: 'Otra-clave-plataforma' });
    ok(r.status === 200, 'el administrador original cambia su contraseña');
    r = await call('POST', '/api/platform/login', null, { username: 'admin', password: 'Otra-clave-plataforma' }); ok(r.status === 200, 'y entra con la nueva');
  } else console.log('(sin PLATFORM_PWD: se saltea la prueba de plataforma)');

  console.log(`\n${pass} OK, ${fail} fallas`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
