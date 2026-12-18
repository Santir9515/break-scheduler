#!/usr/bin/env node
// Emula una o varias jornadas reales (Excel de logueos) con el algoritmo de breaks de la app y compara:
// lo que pasó, lo que habría hecho la app antes de anticipar a los que no entraron, lo que hace ahora y
// el mejor reparto posible (flujo de costo mínimo, con su cota inferior cuando no se puede probar el
// óptimo). No usa la base de datos: llama directo a pickBreak.
//
// Uso (desde backend/):
//   node scripts/emular-jornada.js [--requerido ../Requerido.xlsx] [--md informe.md] [--json datos.json] logueos1.xlsx [...]
//
// Formato de cada archivo de logueos (primera hoja, una fila por jornada, encabezado en la fila 1):
//   A ID · B Apellido · C Nombre · D jornada "HH:MM - HH:MM" (el encabezado es el día: "miércoles") ·
//   E break que se tomó (hora de Excel o "-") · F equipo · G Presente (TRUE/FALSE) · H ingreso · I salida
// El requerido es el mismo Excel que se carga en la app (se multiplica por 2 y se redondea hacia arriba).
// El informe no incluye nombres: solo cantidades por intervalo.
const fs = require('fs');
const path = require('path');
const XLSX = require(path.join(__dirname, '../../frontend/node_modules/xlsx')); // la dependencia está en el frontend
const { pickBreak, planBreaks, estimateBreaks } = require('../src/lib/breakAlgo');
const { lunchFor, t2m, m2t } = require('../src/lib/time');

// ── Argumentos ──
const args = process.argv.slice(2);
const opt = (name, def) => { const i = args.indexOf(name); if (i < 0) return def; const v = args[i + 1]; args.splice(i, 2); return v; };
const reqFile = opt('--requerido', path.join(__dirname, '../../Requerido.xlsx'));
const mdFile = opt('--md', null);
const jsonFile = opt('--json', null); // resultados completos por intervalo, para otros análisis
if (!args.length) { console.error('Falta al menos un archivo de logueos'); process.exit(1); }

const T = Array.from({ length: 48 }, (_, i) => i * 30);
const norm = s => String(s).trim().toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
const reqRows = XLSX.utils.sheet_to_json(XLSX.readFile(reqFile).Sheets[XLSX.readFile(reqFile).SheetNames[0]], { header: 1 });
const requiredFor = day => {
  const r = reqRows.find(x => norm(x[4]) === norm(day));
  if (!r) throw new Error(`no hay requerido para "${day}" en ${reqFile}`);
  return T.map((t, i) => Math.ceil(Math.round(Number(r[5 + i] || 0) * 2 * 1000) / 1000));
};

const frac = v => typeof v === 'number' ? Math.round(v * 1440) : null; // hora de Excel → minutos
const span = (s, e) => { const sm = t2m(s); let em = t2m(e); if (em <= sm) em += 1440; return [sm, em]; };

// ── Una jornada ──
const emulate = file => {
  const ws = XLSX.readFile(file);
  const rows = XLSX.utils.sheet_to_json(ws.Sheets[ws.SheetNames[0]], { header: 1, defval: '' });
  const day = String(rows[0][3]).trim();
  const req = requiredFor(day);
  const reqMap = Object.fromEntries(T.map((t, i) => [m2t(t), req[i]]));

  const people = rows.slice(1).filter(r => /\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}/.test(String(r[3]))).map((r, i) => {
    const [start, end] = String(r[3]).split('-').map(s => s.trim());
    const [sm, em] = span(start, end);
    const present = String(r[6]).toUpperCase() === 'TRUE';
    // ingreso/salida reales; a 1 minuto o menos de la jornada se toma la jornada (p. ej. 23:59 por 00:00)
    let as = frac(r[7]), ae = frac(r[8]);
    as = as == null || Math.abs(as - sm) <= 1 ? sm : as;
    ae = ae == null ? em : (ae < as ? ae + 1440 : ae);
    if (Math.abs(ae - em) <= 1) ae = em;
    const rb = frac(r[4]);
    return { userId: `u${i}`, start, end, sm, em, present, as, ae, lunchMins: lunchFor(start, end),
      realBreak: rb == null ? null : m2t(rb) };
  });
  const present = people.filter(p => p.present);

  // Cumplimiento por intervalo: trabajando (en su horario real y fuera de break) contra el requerido
  const evaluate = list => {
    const iv = T.map((t, i) => {
      const pres = list.filter(p => p.from <= t && t < p.to);
      const onBreak = pres.filter(p => p.breakStart && t2m(p.breakStart) + (t2m(p.breakStart) < p.from ? 1440 : 0) <= t
        && t < t2m(p.breakStart) + (t2m(p.breakStart) < p.from ? 1440 : 0) + p.lunchMins).length;
      return { t: m2t(t), req: req[i], present: pres.length, working: pres.length - onBreak, onBreak };
    });
    const bad = iv.filter(r => r.req && r.working < r.req);
    const withReq = iv.filter(r => r.req);
    return { iv, under: bad.map(r => r.t), deficit: bad.reduce((a, r) => a + r.req - r.working, 0),
      // banda sin penalidad del cliente: 90% a 110% del requerido
      bajo90: withReq.filter(r => r.working < 0.9 * r.req).map(r => r.t),
      sobre110: withReq.filter(r => r.working > 1.1 * r.req).map(r => r.t),
      intervalos: withReq.length,
      minPct: Math.min(...iv.filter(r => r.req).map(r => r.working / r.req * 100)) };
  };
  const real = (p, breakStart) => ({ ...p, from: p.as, to: p.ae, breakStart });
  // para pickBreak: sesión con su horario real
  const asSession = (p, breakStart) => ({ userId: p.userId, start: m2t(p.as), end: m2t(p.ae), lunchMins: lunchFor(m2t(p.as), m2t(p.ae)), breakStart });

  const out = { day, file: path.basename(file), nomina: people.length, presentes: present.length, scen: {} };
  out.scen.sinBreaks = evaluate(present.map(p => real(p, null)));
  out.scen.reales = evaluate(present.map(p => real(p, p.realBreak)));

  // Plan de la noche anterior, como planDay: toda la nómina con su jornada, en orden de entrada.
  // Ahora con el pulido; el de antes era una sola pasada (passes = 0).
  const makePlan = passes => {
    const pl = people.map(p => ({ userId: p.userId, start: p.start, end: p.end, lunchMins: p.lunchMins, breakStart: null }))
      .sort((a, b) => t2m(a.start) - t2m(b.start) || a.userId.localeCompare(b.userId, undefined, { numeric: true }));
    planBreaks(pl, pl, () => [reqMap, reqMap], passes);
    return pl;
  };
  const plan = makePlan(undefined);
  const planOf = Object.fromEntries(plan.map(p => [p.userId, p.breakStart]));
  const planOldOf = Object.fromEntries(makePlan(0).map(p => [p.userId, p.breakStart]));
  out.scen.plan = evaluate(present.map(p => real(p, p.as === p.sm && p.ae === p.em ? planOf[p.userId] : null)));

  // La app en vivo. Cada uno entra a su hora real: si coincide con su jornada confirma el plan; si no,
  // se le asigna al entrar. Cada salida reasigna los breaks pendientes de los que siguen logueados.
  // anticipa=false: como era antes (plan de una pasada; solo cuenta logueados y mueve también en empates).
  // anticipa=true: como ahora (plan pulido; cuenta a los que todavía no entraron y solo mueve si mejora).
  const live = anticipa => {
    const ses = new Map(); // userId → sesión (mientras está logueado)
    const done = [];
    let moved = 0, missed = 0;
    const later = now => anticipa ? plan.filter(p => t2m(p.start) > now && !ses.has(p.userId) && !done.some(d => d.userId === p.userId)) : [];
    const others = now => [...ses.values(), ...later(now)];
    const events = [];
    for (const p of present) { events.push({ t: p.as, kind: 'in', p }); events.push({ t: p.ae, kind: 'out', p }); }
    events.sort((a, b) => a.t - b.t || (a.kind === 'out' ? -1 : 1));
    for (const ev of events) {
      const now = ev.t;
      if (ev.kind === 'in') {
        const confirms = ev.p.as === ev.p.sm && ev.p.ae === ev.p.em;
        const s = asSession(ev.p, confirms ? (anticipa ? planOf : planOldOf)[ev.p.userId] : null);
        ses.set(ev.p.userId, s);
        if (!s.breakStart && s.lunchMins) {
          s.breakStart = pickBreak(s.userId, s.start, s.end, s.lunchMins, others(now), reqMap, reqMap, now);
          if (!s.breakStart) missed++;
        }
        continue;
      }
      const s = ses.get(ev.p.userId); ses.delete(ev.p.userId); done.push(s);
      for (const o of ses.values()) {
        if (!o.breakStart || t2m(o.breakStart) <= now) continue; // ya empezó o pasó
        const nb = pickBreak(o.userId, o.start, o.end, o.lunchMins, others(now), reqMap, reqMap, now, anticipa ? o.breakStart : null);
        if (nb && nb !== o.breakStart) { o.breakStart = nb; moved++; }
      }
    }
    const byId = Object.fromEntries(done.map(s => [s.userId, s.breakStart]));
    return { ...evaluate(present.map(p => real(p, byId[p.userId] ?? null))), moved, missed };
  };
  out.scen.appAntes = live(false);
  out.scen.appAhora = live(true);

  // Flujo real sin plan previo: cada uno entra a su hora y a los 30 minutos (ASSIGN_DELAY_MINS) el job le
  // asigna el break con lo que hay en ese momento: los logueados y los que todavía no entraron (con un
  // break estimado, estimateBreaks). Cada salida reasigna los pendientes que no empiezan en menos de LEAD
  // minutos (REASSIGN_LEAD_MINS de la app). Con VARIANTES='{"nombre":{"estimar":false,"lead":0}}' se
  // agregan escenarios con otros valores. Es lo que hace la app si nadie carga
  // un plan: decide con las contingencias del día (ausencias, retiros, ingresos de más).
  const DELAY = 30;
  const LEAD = Number(process.env.LEAD ?? 120); // REASSIGN_LEAD_MINS de la app
  // estimar: a los que todavía no entraron se les estima el break (si no, cuentan trabajando todo el turno).
  // lead: al reasignar no se mueven los breaks que empiezan en menos de esos minutos.
  const live30 = ({ estimar = true, lead = LEAD } = {}) => {
    const ses = new Map(), done = new Set(), out30 = {};
    let moved = 0, missed = 0;
    const later = now => people.filter(p => t2m(p.start) > now && !ses.has(p.userId) && !done.has(p.userId))
      .map(p => ({ userId: p.userId, start: p.start, end: p.end, lunchMins: p.lunchMins, breakStart: null }));
    const others = now => {
      const lat = later(now), pool = [...ses.values(), ...lat];
      if (estimar) estimateBreaks(lat, pool, () => [reqMap, reqMap]);
      return pool;
    };
    const events = [];
    for (const p of present) {
      events.push({ t: p.as, kind: 'in', p }, { t: p.as + DELAY, kind: 'assign', p }, { t: p.ae, kind: 'out', p });
    }
    const order = { out: 0, in: 1, assign: 2 };
    events.sort((a, b) => a.t - b.t || order[a.kind] - order[b.kind]);
    for (const ev of events) {
      const now = ev.t;
      if (ev.kind === 'in') { ses.set(ev.p.userId, asSession(ev.p, null)); continue; }
      const s = ses.get(ev.p.userId);
      if (ev.kind === 'assign') {
        if (!s || s.breakStart || !s.lunchMins) continue;
        s.breakStart = pickBreak(s.userId, s.start, s.end, s.lunchMins, others(now), reqMap, reqMap, now);
        if (!s.breakStart) missed++;
        continue;
      }
      ses.delete(ev.p.userId); done.add(ev.p.userId); out30[ev.p.userId] = s.breakStart;
      const pool = others(now); // como la app: una estimación por reasignación
      for (const o of ses.values()) {
        if (!o.breakStart || t2m(o.breakStart) < now + lead) continue;
        const nb = pickBreak(o.userId, o.start, o.end, o.lunchMins, pool, reqMap, reqMap, now, o.breakStart);
        if (nb && nb !== o.breakStart) { o.breakStart = nb; moved++; }
      }
    }
    return { ...evaluate(present.map(p => real(p, out30[p.userId] ?? null))), moved, missed };
  };
  out.scen.app30 = live30();
  if (process.env.VARIANTES) for (const [k, o] of Object.entries(JSON.parse(process.env.VARIANTES))) out.scen[k] = live30(o);

  // Mejor reparto posible (referencia, no es lo que hace la app): horarios permitidos de cada uno
  const slotsOf = p => {
    const lo = p.from + 90, hi = p.to - p.lunchMins - 90;
    if (lo > hi) return [Math.max(p.from + 90, Math.min(Math.round((p.from + p.to - p.lunchMins) / 2 / 30) * 30, hi))];
    const r = []; for (let x = Math.ceil(lo / 30) * 30; x <= Math.floor(hi / 30) * 30; x += 30) r.push(x); return r;
  };

  // Óptimo (flujo de costo mínimo): cada uno elige un horario; el k-ésimo break en el intervalo t
  // cuesta 1 si deja trabajando menos que el requerido. Los almuerzos que tocan 2 intervalos se cuentan
  // solo en el primero (relajación → cota inferior); la asignación se evalúa completa (cota superior).
  {
    const ps = present.map(p => ({ ...asSession(p, null), from: p.as, to: p.ae })).filter(p => p.lunchMins);
    const presAt = t => present.filter(p => p.as <= t && t < p.ae).length;
    const slotIdx = new Map(); const slotList = [];
    const sid = x => { if (!slotIdx.has(x)) { slotIdx.set(x, slotList.length); slotList.push(x); } return slotIdx.get(x); };
    ps.forEach(p => p.opts = slotsOf(p).map(sid));
    const P = ps.length, S = slotList.length, src = 0, sink = 1 + P + S, N = sink + 1;
    const g = Array.from({ length: N }, () => []);
    const add = (u, v, cap, cost) => { g[u].push({ v, cap, cost, r: g[v].length }); g[v].push({ v: u, cap: 0, cost: -cost, r: g[u].length - 1 }); };
    ps.forEach((p, i) => { add(src, 1 + i, 1, 0); p.opts.forEach(j => add(1 + i, 1 + P + j, 1, 0)); });
    slotList.forEach((x, j) => {
      const t = x % 1440; const iv = Math.floor(t / 30); const rq = req[iv] || 0; const pr = presAt(Math.floor(x / 30) * 30);
      const free = rq ? Math.max(0, pr - rq) : P;
      if (free) add(1 + P + j, sink, free, 0);
      add(1 + P + j, sink, P, 1);
    });
    let cost = 0;
    for (let f = 0; f < P; f++) { // camino más corto (Bellman-Ford con cola)
      const dist = Array(N).fill(Infinity), prev = Array(N).fill(null), inq = Array(N).fill(false);
      dist[src] = 0; const q = [src];
      while (q.length) { const u = q.shift(); inq[u] = false;
        g[u].forEach((e, k) => { if (e.cap > 0 && dist[u] + e.cost < dist[e.v]) { dist[e.v] = dist[u] + e.cost; prev[e.v] = [u, k]; if (!inq[e.v]) { inq[e.v] = true; q.push(e.v); } } }); }
      if (dist[sink] === Infinity) break;
      for (let v = sink; v !== src; ) { const [u, k] = prev[v]; g[u][k].cap--; g[v][g[u][k].r].cap++; v = u; }
      cost += dist[sink];
    }
    ps.forEach((p, i) => { const e = g[1 + i].find(e => e.v > P && e.cap === 0 && e.v < sink); p.breakStart = m2t(slotList[e.v - 1 - P]); });
    const base = out.scen.sinBreaks.deficit;
    const all = [...ps, ...present.filter(p => !p.lunchMins).map(p => ({ ...asSession(p, null), from: p.as, to: p.ae }))];
    const flowBest = evaluate(all);
    // Descenso por coordenadas exacto: los almuerzos de 2+ intervalos se fijan uno por uno en cada opción
    // y el resto (1 intervalo) se resuelve con el flujo exacto.
    const multi = ps.filter(p => Math.ceil((t2m(p.breakStart) % 30 + p.lunchMins) / 30) > 1 || p.lunchMins > 30);
    const single = ps.filter(p => !multi.includes(p));
    const solveSingles = () => {
      const pts = T.map(t => present.filter(p => p.as <= t && t < p.ae).length - multi.filter(m => { const b = t2m(m.breakStart); return b <= t && t < b + m.lunchMins; }).length);
      const sl = new Map(), list = []; const id = x => { if (!sl.has(x)) { sl.set(x, list.length); list.push(x); } return sl.get(x); };
      single.forEach(p => p._o = slotsOf(p).map(id));
      const P2 = single.length, S2 = list.length, sk = 1 + P2 + S2, N2 = sk + 1;
      const G = Array.from({ length: N2 }, () => []);
      const ad = (u, v, cap, cost) => { G[u].push({ v, cap, cost, r: G[v].length }); G[v].push({ v: u, cap: 0, cost: -cost, r: G[u].length - 1 }); };
      single.forEach((p, i) => { ad(0, 1 + i, 1, 0); p._o.forEach(j => ad(1 + i, 1 + P2 + j, 1, 0)); });
      list.forEach((x, j) => { const iv = Math.floor((x % 1440) / 30); const rq = req[iv] || 0; const fr = rq ? Math.max(0, pts[iv] - rq) : P2; if (fr) ad(1 + P2 + j, sk, fr, 0); ad(1 + P2 + j, sk, P2, 1); });
      for (let f = 0; f < P2; f++) {
        const d = Array(N2).fill(Infinity), pv = Array(N2).fill(null), iq = Array(N2).fill(false); d[0] = 0; const q = [0];
        while (q.length) { const u = q.shift(); iq[u] = false; G[u].forEach((e, k) => { if (e.cap > 0 && d[u] + e.cost < d[e.v]) { d[e.v] = d[u] + e.cost; pv[e.v] = [u, k]; if (!iq[e.v]) { iq[e.v] = true; q.push(e.v); } } }); }
        for (let v = sk; v !== 0; ) { const [u, k] = pv[v]; G[u][k].cap--; G[v][G[u][k].r].cap++; v = u; }
      }
      single.forEach((p, i) => { const e = G[1 + i].find(e => e.v > P2 && e.v < sk && e.cap === 0); p.breakStart = m2t(list[e.v - 1 - P2]); });
      return evaluate(all);
    };
    let bestEv = solveSingles(), bestSnap = all.map(p => p.breakStart);
    let better = true;
    while (better) { better = false;
      for (const m of multi) { const keepB = m.breakStart;
        for (const x of slotsOf(m)) { m.breakStart = m2t(x); const e = solveSingles();
          if (e.deficit < bestEv.deficit || (e.deficit === bestEv.deficit && e.minPct > bestEv.minPct + 1e-9)) { bestEv = e; bestSnap = all.map(p => p.breakStart); better = true; } }
        all.forEach((p, i) => p.breakStart = bestSnap[i]); } }
    const fin = flowBest.deficit <= bestEv.deficit ? flowBest : bestEv;
    out.scen.optimo = { ...fin, lb: base + cost };
  }
  return out;
};

// ── Informe ──
const LABEL = {
  sinBreaks: 'Sin breaks (techo: la gente que vino)', reales: 'Plan manual (columna Break)', plan: 'Plan de la noche anterior',
  app30: 'App: break a los 30 min de entrar',
  appAntes: 'App en vivo, como era antes', appAhora: 'App en vivo, como es ahora', optimo: 'Mejor reparto posible',
};
const results = args.map(emulate);
const md = [];
md.push(`# Emulación de jornadas con el algoritmo de breaks`, '', `Requerido: ${path.basename(reqFile)} (×2, redondeado hacia arriba). Generado el ${new Date().toISOString().slice(0, 10)}.`, '');
if (results.length > 1) {
  md.push('## Resumen', '', '| Día | Archivo | Presentes | Imposibles (faltaba gente aun sin breaks) | Breaks reales | App antes | App ahora | Mejor posible |', '|---|---|---|---|---|---|---|---|');
  for (const r of results) {
    const c = k => `${r.scen[k].under.length} int. / ${r.scen[k].deficit} pers.${r.scen[k].lb != null && r.scen[k].lb < r.scen[k].deficit ? ` (cota ${r.scen[k].lb})` : ''}`;
    md.push(`| ${r.day} | ${r.file} | ${r.presentes}/${r.nomina} | ${c('sinBreaks')} | ${c('reales')} | ${c('appAntes')} | ${c('appAhora')} | ${c('optimo')} |`);
  }
  md.push('');
}
for (const r of results) {
  md.push(`## ${r.day} (${r.file})`, '', `Nómina ${r.nomina}, presentes ${r.presentes}, ausentes ${r.nomina - r.presentes}.`, '');
  md.push('| Escenario | Intervalos debajo del 100% | Faltante total (personas×intervalo) | Peor % | Breaks movidos | Sin break |', '|---|---|---|---|---|---|');
  for (const [k, v] of Object.entries(r.scen)) {
    md.push(`| ${(LABEL[k] || k)} | ${v.under.length}${v.under.length ? ` (${v.under.join(', ')})` : ''} | ${v.deficit}${v.lb != null && v.lb < v.deficit ? ` (no baja de ${v.lb})` : ''} | ${Math.round(v.minPct)}% | ${v.moved ?? ''} | ${v.missed ?? ''} |`);
  }
  md.push('', 'Trabajando por intervalo (entre paréntesis, en break):', '',
    '| Intervalo | Requerido | Presentes | Breaks reales | App antes | App ahora | Mejor posible |', '|---|---|---|---|---|---|---|');
  for (let i = 0; i < 48; i++) {
    const g = k => r.scen[k].iv[i];
    if (!g('sinBreaks').req && !g('sinBreaks').present) continue;
    const c = k => `${g(k).working} (${g(k).onBreak})${g(k).req && g(k).working < g(k).req ? ' ⚠' : ''}`;
    md.push(`| ${g('sinBreaks').t} | ${g('sinBreaks').req} | ${g('sinBreaks').present} | ${c('reales')} | ${c('appAntes')} | ${c('appAhora')} | ${c('optimo')} |`);
  }
  md.push('');
}
const text = md.join('\n');
if (mdFile) { fs.writeFileSync(mdFile, text); console.log(`Informe: ${mdFile}`); }
if (jsonFile) fs.writeFileSync(jsonFile, JSON.stringify(results));
for (const r of results) {
  console.log(`\n${r.day} (${r.file}): ${r.presentes}/${r.nomina} presentes`);
  console.table(Object.fromEntries(Object.entries(r.scen).map(([k, v]) => [(LABEL[k] || k),
    { debajo: v.under.length, faltante: v.deficit, peorPct: Math.round(v.minPct), movidos: v.moved ?? '', sinBreak: v.missed ?? '' }])));
}
